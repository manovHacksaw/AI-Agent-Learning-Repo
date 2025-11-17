import { GoogleGenerativeAI } from "@google/generative-ai";

// Gemini API key is loaded from environment variables (.env handled by Bun)
const GEMINI_API_KEY = Bun.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
    throw new Error("Missing GEMINI_API_KEY environment variable");
}

const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

function getWeatherDetails(city) {
    const temps = {
        "Kolkata": "20°C",
        "Mumbai": "25°C",
        "Delhi": "22°C",
        "Bangalore": "28°C",
        "Chennai": "26°C",
        "Hyderabad": "27°C",
        "Ahmedabad": "24°C",
        "Jaipur": "23°C",
        "Lucknow": "21°C"
    };
    return temps[city] || "Unknown city";
}

const SYSTEM_PROMPT = `
You are an AI assistant that follows a START, PLAN, ACTION, OBSERVATION, OUTPUT cycle.

Available tools: 
- getWeatherDetails(city: string): Returns temperature for a city

INSTRUCTIONS:
1. When you receive a user query, respond with your PLAN in JSON format: {"type": "plan", "plan": "your plan here"}
2. Then specify the ACTION in JSON format: {"type": "action", "function": "getWeatherDetails", "input": "CityName"}
3. Wait for the OBSERVATION (tool result)
4. If you need more tool calls, output another PLAN and ACTION
5. When done, output the final answer: {"type": "output", "output": "your final answer"}

IMPORTANT: 
- Output ONLY valid JSON objects, one per message
- Each response should be either a plan, action, or output
- Do not include multiple JSON objects in one response
- Do not add extra text outside the JSON

EXAMPLE FLOW:
User: "What is the sum of weather of Kolkata and Mumbai?"
Assistant: {"type": "plan", "plan": "I need to get weather for Kolkata first"}
Assistant: {"type": "action", "function": "getWeatherDetails", "input": "Kolkata"}
[System returns observation]
Assistant: {"type": "plan", "plan": "Now I need to get weather for Mumbai"}
Assistant: {"type": "action", "function": "getWeatherDetails", "input": "Mumbai"}
[System returns observation]
Assistant: {"type": "output", "output": "The sum of temperatures is 45°C (20°C + 25°C)"}
`;

async function processMessage(chat, userQuery) {
    console.log("\n=== USER QUERY ===");
    console.log("USER:", userQuery);
    
    // Send user message
    let result = await chat.sendMessage(userQuery);
    let aiResponse = result.response.text();
    
    console.log("\n=== AI RESPONSE ===");
    console.log("AI:", aiResponse);
    
    // Keep processing until we get an output
    let maxSteps = 10;
    let step = 0;
    
    while (step < maxSteps) {
        step++;
        
        // Parse AI response to see what action it wants
        try {
            // Extract all JSON objects from the response
            const jsonMatches = aiResponse.match(/\{[^}]+\}/g);
            
            if (jsonMatches) {
                console.log("\n=== PARSED RESPONSES ===");
                
                let actionObject = null;
                let outputObject = null;
                let planObject = null;
                
                // Parse each JSON object
                for (const jsonStr of jsonMatches) {
                    const parsed = JSON.parse(jsonStr);
                    console.log(`Type: ${parsed.type}`, parsed);
                    
                    if (parsed.type === "action") {
                        actionObject = parsed;
                    }
                    if (parsed.type === "output") {
                        outputObject = parsed;
                    }
                    if (parsed.type === "plan") {
                        planObject = parsed;
                    }
                }
                
                // If we have output, we're done
                if (outputObject) {
                    console.log("\n=== FINAL OUTPUT ===");
                    console.log("OUTPUT:", outputObject.output);
                    return outputObject.output;
                }
                
                // If we have an action, execute it
                if (actionObject) {
                    console.log("\n=== TOOL EXECUTION ===");
                    console.log("Function:", actionObject.function);
                    console.log("Input:", actionObject.input);
                    
                    const observation = getWeatherDetails(actionObject.input);
                    console.log("Observation:", observation);
                    
                    // Send observation back to AI
                    console.log("\n=== SENDING OBSERVATION TO AI ===");
                    result = await chat.sendMessage(
                        `{"type": "observation", "observation": "${observation}"}`
                    );
                    aiResponse = result.response.text();
                    console.log("AI:", aiResponse);
                    continue; // Continue the loop to process next response
                }
                
                // If we only have a plan, ask AI to proceed with action
                if (planObject && !actionObject && !outputObject) {
                    console.log("\n=== ASKING AI TO PROCEED ===");
                    result = await chat.sendMessage("Please proceed with the action.");
                    aiResponse = result.response.text();
                    console.log("AI:", aiResponse);
                    continue;
                }
                
                // No recognized type
                console.log("\n=== NO ACTION OR OUTPUT ===");
                break;
            } else {
                console.log("\n=== NO JSON FOUND ===");
                break;
            }
        } catch (e) {
            console.log("\nError parsing response:", e.message);
            console.log("Raw response:", aiResponse);
            break;
        }
    }
    
    if (step >= maxSteps) {
        console.log("\n=== MAX STEPS REACHED ===");
    }
}

async function handleAction(chat, actionObject) {
    console.log("\n=== TOOL EXECUTION ===");
    console.log("Function:", actionObject.function);
    console.log("Input:", actionObject.input);
    
    const observation = getWeatherDetails(actionObject.input);
    console.log("Observation:", observation);
    
    // Send observation back to AI
    console.log("\n=== SENDING OBSERVATION TO AI ===");
    const observationResult = await chat.sendMessage(
        `{"type": "observation", "observation": "${observation}"}`
    );
    const observationResponse = observationResult.response.text();
    
    console.log("AI:", observationResponse);
    
    // Check if this response has output or another action
    const finalJsonMatches = observationResponse.match(/\{[^}]+\}/g);
    if (finalJsonMatches) {
        for (const jsonStr of finalJsonMatches) {
            const parsed = JSON.parse(jsonStr);
            if (parsed.type === "output") {
                console.log("\n=== FINAL OUTPUT ===");
                console.log("OUTPUT:", parsed.output);
                return parsed.output;
            } else if (parsed.type === "action") {
                // Recursive call for chained actions
                return await handleAction(chat, parsed);
            }
        }
    }
}


async function run() {
    const model = genAI.getGenerativeModel({ 
        model: "gemini-2.0-flash",
        systemInstruction: SYSTEM_PROMPT
    });

    // Start a chat session
    const chat = model.startChat({
        history: [],
    });

    console.log("=== CHAT SESSION STARTED ===");
    console.log("Type your questions (or 'exit' to quit)\n");
    
    // Main loop for interactive chat
    while (true) {
        // Use Bun's built-in prompt
        const userInput = prompt("You: ");
        
        if (!userInput || userInput.trim().toLowerCase() === 'exit' || userInput.trim().toLowerCase() === 'quit') {
            console.log("\nGoodbye!");
            break;
        }
        
        if (userInput.trim()) {
            await processMessage(chat, userInput.trim());
        }
        
        console.log("\n" + "=".repeat(50) + "\n");
    }
}

run().catch(console.error);