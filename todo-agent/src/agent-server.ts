// import { GoogleGenerativeAI } from "@google/generative-ai";
// import { Readline } from "readline/promises";

// const apiKey = process.env.GEMINI_API_KEY;
// if (!apiKey) throw new Error("GEMINI_API_KEY not set in environment");

// const genAI = new GoogleGenerativeAI(apiKey);

// function parseJSON(text) {
//     try { return JSON.parse(text.trim()); } catch { return null; }
//   }


//   async function handleUserQuery(userQuery: string){
//     const model = genAI.getGenerativeModel(
//         {
//             model: "gemini-2.5-flash",  
//             systemInstruction: SYSTEM_PROMPT,       
//         }
//     )

//     const messages = [{role: "system", content: SYSTEM_PROMPT}]

//     while(true){
        
//     }
       
//   }