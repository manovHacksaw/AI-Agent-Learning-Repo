import axios from "axios";
import * as cheerio from "cheerio";
import { GoogleGenAI } from "@google/genai";
import { ChromaClient } from "chromadb";
import dotenv from "dotenv";

dotenv.config();

const chromaClient = new ChromaClient({
    host: "localhost",
    port: 8000
});
await chromaClient.heartbeat();
const ai = new GoogleGenAI({});

const WEB_COLLECTION_NAME = "WEB_SCRAPED_DATA_COLLECTION-1";

const webEmbeddingCollection = await chromaClient.getOrCreateCollection({
    name: "web-embedding"
});



async function scrapeWebPage(url: string = "https://maybe-manov.vercel.app/") {
        const response = await axios.get(url, {
            headers: {
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
            },
            validateStatus: (status) => status < 400
        });
        
        // Check if response is HTML
        const contentType = response.headers['content-type'] || '';
        if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
            throw new Error(`Not an HTML page. Content-Type: ${contentType}`);
        }
        
        const data = response.data;
        const $ = cheerio.load(data);

        // Extract text content instead of raw HTML to reduce size
        const pageHead = $('head').text().trim();
        const pageBody = $('body').text().trim();

        const internalLinks: string[] = [];
        const externalLinks: string[] = [];

        $('a').each((index, element) => {
            
            const href = $(element).attr('href');
            if (!href) return;
            
            // Skip hash-only links (client-side navigation)
            if (href.startsWith('#')) return;
            
            // Skip non-HTML file extensions
            const nonHtmlExtensions = ['.pdf', '.jpg', '.jpeg', '.png', '.gif', '.svg', '.ico', '.zip', '.tar', '.gz', '.mp4', '.mp3', '.avi', '.mov', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx'];
            const lowerHref = href.toLowerCase();
            if (nonHtmlExtensions.some(ext => lowerHref.endsWith(ext))) {
                return;
            }
            
            if (href.startsWith('https') || href.startsWith('http')) {
                externalLinks.push(href);
            } else{
                internalLinks.push(href);
            }
        });


        

      return{
            pageHead,
            pageBody,
            internalLinks,
            externalLinks
        }

       
}   
 
async function generateVectorEmbeddings(text: string): Promise<number[]>{
    if (!text) return [];

    // Limit text to 8000 characters (Gemini embedding API limit is ~2048 tokens, ~8000 chars is safe)
    const maxLength = 8000;
    const truncatedText = text.length > maxLength ? text.substring(0, maxLength) : text;


    const embedding = await ai.models.embedContent({
        model: 'gemini-embedding-001',
        contents: truncatedText,
    });

    return embedding.embeddings?.[0]?.values || [];
}

function chunkText(text: string, maxChars: number = 8000): string[]{
        if(!text || maxChars <= 0) return [];

        const chunks: string[] = [];
        for(let i = 0; i < text.length; i += maxChars){
            chunks.push(text.substring(i, i + maxChars));
        }
        return chunks;

}


// Track visited URLs to avoid infinite loops
const visitedUrls = new Set<string>();

// Normalize URL by removing hash fragments and trailing slashes
function normalizeUrl(url: string): string {
    try {
        const urlObj = new URL(url);
        urlObj.hash = ''; // Remove hash fragment
        let normalized = urlObj.toString();
        // Remove trailing slash except for root
        if (normalized.endsWith('/') && normalized.split('/').length > 4) {
            normalized = normalized.slice(0, -1);
        }
        return normalized;
    } catch {
        // Fallback: just remove hash
        const hashIndex = url.indexOf('#');
        return hashIndex >= 0 ? url.substring(0, hashIndex) : url;
    }
}

async function ingest(url : string = ''){
    const normalizedUrl = normalizeUrl(url);
    
    // Skip if already visited (check normalized URL)
    if (visitedUrls.has(normalizedUrl)) {
        console.log(`Skipping already visited URL: ${normalizedUrl}`);
        return;
    }
    visitedUrls.add(normalizedUrl);

    console.log(`Ingesting URL: ${url}`);
    
    let pageHead: string | null = null;
    let pageBody: string | null = null;
    let internalLinks: string[] = [];
    
    try {
        const result = await scrapeWebPage(url);
        pageHead = result.pageHead;
        pageBody = result.pageBody;
        internalLinks = result.internalLinks;
    } catch (error) {
        console.log(`Error scraping ${url}: ${error instanceof Error ? error.message : 'Unknown error'}`);
        return;
    }
    
    // Deduplicate internal links
    const uniqueInternalLinks = Array.from(new Set(internalLinks));
    
    // List all internal links before processing
    console.log(`\nFound ${uniqueInternalLinks.length} unique internal links (${internalLinks.length} total):`);
    uniqueInternalLinks.forEach((link, index) => {
        console.log(`  ${index + 1}. ${link}`);
    });
    
    // Only process head if it has content
    if (pageHead) {
        const headEmbedding = await generateVectorEmbeddings(pageHead);
        // Add delay to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
    
    const bodyChunks = chunkText(pageBody || '', 8000);

    for (const chunk of bodyChunks){
        if (!chunk.trim()) continue;
        
        const embedding = await generateVectorEmbeddings(chunk);
        // Use normalized URL for database to avoid duplicates
        await insertIntoDB({embeddings: embedding, url: normalizedUrl, body: chunk, head: pageHead || ''});
        console.log(`Processed chunk of ${chunk.length} characters`);
        
        // Add delay between API calls to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 1000));
    }

    // Limit recursive ingestion to prevent too many API calls
    const maxLinks = 10;
    const linksToProcess = uniqueInternalLinks.slice(0, maxLinks);
    
    console.log(`\nProcessing ${linksToProcess.length} of ${uniqueInternalLinks.length} unique internal links (max: ${maxLinks}):`);
    linksToProcess.forEach((link, index) => {
        console.log(`  ${index + 1}. ${link}`);
    });
    console.log('');
    
    for (const link of linksToProcess){
        try {
            // Construct full URL and normalize it
            const fullUrl = link.startsWith('http') ? link : new URL(link, url).toString();
            const normalizedLink = normalizeUrl(fullUrl);
            
            // Skip if it's the same page (just with different hash)
            if (normalizedLink === normalizedUrl) {
                console.log(`Skipping same-page link: ${link}`);
                continue;
            }
            
            await ingest(normalizedLink);
        } catch (error) {
            console.log(`Invalid link skipped: ${link} - ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
    }

    console.log(`Ingesting completed for URL: ${url}`);
}

async function insertIntoDB({embeddings, url, body, head}: {embeddings: number[], url: string, body: string, head: string}){
    const collection = await chromaClient.getOrCreateCollection({
        name: WEB_COLLECTION_NAME
    });
    collection.add({
        ids: [url],
        embeddings: [embeddings],
        metadatas: [{url, body}]
    })
}

// ingest("https://maybe-manov.vercel.app/")

async function chat(query: string){
        console.log(`\n=== Chat Query: "${query}" ===`);
        const queryEmbedding = await generateVectorEmbeddings(query);
        if (queryEmbedding.length === 0){
            console.log("Unable to generate embedding for the query. Aborting chat search.");
            return;
        }

        const collection = await chromaClient.getOrCreateCollection({
            name: WEB_COLLECTION_NAME 
        });

        const collectionResults = await collection.query({
            nResults: 5, 
            queryEmbeddings: [queryEmbedding]
        });

        const metadataList = collectionResults.metadatas?.[0] ?? [];
        const body = metadataList
            .map((entry) => typeof entry?.body === "string" ? entry.body : "")
            .filter(Boolean)
            .join("\n\n");
        if (body) {
            // console.log("BODY: ", body);
        }

        const metadatas = metadataList;
        if (metadatas.length === 0){
            console.log("No matching documents found.");
            return;
        }

        metadatas.forEach((metadata, index) => {
            // console.log("MEtaData: ", metadata)
            const url = typeof metadata?.url === "string" ? metadata.url : "Unknown URL";
            const bodyText = typeof metadata?.body === "string" ? metadata.body : "";
            const preview = bodyText.length > 200 ? `${bodyText.slice(0, 200)}...` : (bodyText || "No preview");
            // console.log(`\nResult ${index + 1}: ${url}`);
            // console.log(`Preview: ${preview}`);
        });

        const promptContext = body
            ? `Use the following context scraped from the site to answer the question.\n\nContext:\n${body}\n\nQuestion: ${query}`
            : query;

        const chatResponse = await ai.models.generateContent({
            model: "gemini-2.0-flash",
            contents: [
                {
                    role: "user",
                    parts: [{ text: promptContext }]
                }
            ]
        });

        const answer = chatResponse.text?.trim() ?? "";

        if (answer) {
            console.log("\n=== AI Response ===");
            console.log(answer);
        } else {
            console.log("\n=== AI Response ===\nNo response generated.");
        }
    
        return answer;
}

chat(`Well, tell me the pros and cons of hiring Manob for building an Interactive Content Platform? My 
interact with brand-led campaigns without needing any technical expertise. The system
is structured around simplicity, accessibility, and rewarding participation.
1.1 Purpose of the Platform
The core purpose of the platform is to help brands generate authentic engagement while
enabling everyday users and creators to earn rewards for their involvement. Instead of
relying on traditional advertising, brands leverage the creativity and participation of real
users, creating a mutually beneficial environment for everyone on the platform.
2 User Roles and Experience
2.1 Brands
Brands join the platform to launch promotional events. Their experience is intentionally
streamlined to resemble any modern marketing or advertising tool. Brands can:
• Create two different types of events:
– Vote-Only Events: Brands upload their own promotional materials, such as
images or videos, and users participate by voting on them.
– Post-and-Vote Events: Creators submit original content during a posting phase,
after which users vote on the submissions.
• Set the event duration and reward budget.
• Pay using mainstream payment options such as UPI, debit/credit cards, net banking,
or PayPal.
• Track engagement metrics like impressions, views, clicks, and participation.
• Conclude an event automatically when the allocated reward budget finishes or manually
after a minimum time threshold.
From the brand’s perspective, the platform feels like a standard marketing dashboard—
clean, intuitive, and free from any technical complexities.
4
2.2 Creators
Creators participate in events that require content submission. Their experience empha-
sizes creativity, fairness, and transparency. During the Posting Phase, creators:
• Upload original content according to the brand’s theme and guidelines.
• Submit entries privately—submissions remain hidden until the posting period ends to
prevent copying or idea theft.
When the Voting Phase begins, all submitted content becomes publicly visible.
Creators earn rewards based on the number of votes their submissions receive. This
system encourages authentic, quality-driven creative contributions and gives creators a
chance to monetize their skills.
2.3 General Users (Voters)
Any user can participate by voting in events. The voting experience is designed to be as
simple and familiar as possible:
• Users browse active events and explore all visible content.
• Voting is frictionless—users simply select their preferred entries.
• Each vote earns the user a reward, which is reflected in their profile immediately
afterward.
Users do not see real-time vote counts; results are revealed only once the event ends.
This prevents biased voting and ensures fairness throughout the voting phase.
3 Reward System
A central component of the platform is its reward system, which incentivizes participation
across all user roles. Rewards accumulate automatically and can be managed through a
simple interface.
• Users earn rewards proportional to their actions—creators earn for votes on their con-
tent, and voters earn for each vote they cast.
• A portion of the rewards can be withdrawn as real money.
• Another portion may be held for long-term benefits, allowing users to earn additional
periodic returns.
To users, the reward system appears as a standard points or credits program found
in many consumer apps. They do not need to understand any technical mechanisms
happening behind the scenes.
5
4 Overall User Experience Philosophy
The platform is intentionally designed to hide all internal complexities. The focus is on
delivering a seamless, modern, and enjoyable experience across every user role. The UX
philosophy includes:
• Familiar Web2 behavior: Users interact with the system like any other social or
engagement-based application.
• Simplicity: Every action—from posting content to voting to withdrawing rewards—is
distilled into clear, intuitive steps.
• Fairness and Transparency: Hidden submissions during posting, concealed vote
counts during events, and structured reward distribution ensure that all participants
feel respected and valued.
• Value-driven Participation: Users earn tangible rewards for engagement, and brands
benefit from authentic, high-quality interactions.
Overall, the platform offers a modern, inclusive, and engaging environment where
creativity, participation, and brand storytelling come together in a unified, easy-to-use
experience.`);