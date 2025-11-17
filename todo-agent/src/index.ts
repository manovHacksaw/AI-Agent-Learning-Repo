import { GoogleGenerativeAI } from '@google/generative-ai';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { db } from './db';
import { todosTable } from './schema';
import {
        eq,
        ilike,
        type InferInsertModel,
        type InferSelectModel,
} from 'drizzle-orm';



export type Todo = InferSelectModel<typeof todosTable>;
export type NewTodo = InferInsertModel<typeof todosTable>;

const SYSTEM_PROMPT = `
You are an AI Todo assistant that can help you manage the user's todos.
You have the following states: START, PLAN, ACTION, OBSERVATION and OUTPUT 
Wait for the user's prompt and first PLAN using available tools.
Always ask for missing details when the user's request is unclear or incomplete, so the correct information can be gathered before taking action.
After planning take ACTION based on the plan. 

You can manage tasks by adding new todos, searching for existing todos, updating existing todos, and deleting todos.


The todo schema is as follows:
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    isCompleted: boolean('is_completed').notNull().default(false),

Available Tools:
- getAllTodos(): Get all todos
- createTodo(todo: NewTodo): Creates a new todo in the database, by taking a todo as an input.
- searchTodos(query: string): Search for todos matching the query string using the iLike operator.
- updateTodo(id: number, updates: Partial<Omit<NewTodo, 'id'>>): Update an existing todo
- deleteTodo(id: number): Delete an existing todo

Your Example Workflow is as follows:

START
{"type":"user","user":"Add a task for hitting the gym tomorrow"}

PLAN
{"type":"plan","plan":"The user wants to add a new task. I need to determine the details of the todo before calling a tool."}

OUTPUT
{"type":"output","output":"Understood. I will now proceed to create the task."}

PLAN
{"type":"plan","plan":"The user wants to add a todo: 'Hit the gym tomorrow'. I will call the createTodo tool with the appropriate fields."}

ACTION
{"type":"action","function":"createTodo","input":{"title":"Hit the gym tomorrow","description":"I need to hit the gym tomorrow","completed":false}}

OBSERVATION
{"type":"observation","observation":"Todo created successfully."}

OUTPUT
{"type":"output","output":"Your task 'Hit the gym tomorrow' has been added successfully."}



`; 


const apiKey = Bun.env.GEMINI_API_KEY;

if (!apiKey) {
    throw new Error("Missing GEMINI_API_KEY environment variable");
}

const genAI = new GoogleGenerativeAI(apiKey);

const model = genAI.getGenerativeModel({
    model: "gemini-2.5-flash",
    systemInstruction: SYSTEM_PROMPT
  });

export async function getAllTodos(): Promise<Todo[]> {
        return db.select().from(todosTable);
        }

export async function createTodo(todo: NewTodo): Promise<Todo> {
        try {
            const [insertedTodo] = await db
                .insert(todosTable)
                .values(todo)
                .returning();

            if (!insertedTodo) {
                throw new Error('Failed to create todo: No todo was returned');
            }

            return insertedTodo;
        } catch (error: any) {
            console.error('createTodo error:', error);
            throw new Error(`Failed to create todo: ${error.message}`);
        }
        }

export async function searchTodos(query: string): Promise<Todo[]> {
        return db
            .select()
            .from(todosTable)
            .where(ilike(todosTable.title, `%${query}%`));
        }

export async function updateTodo(
        id: number,
        updates: Partial<Omit<NewTodo, 'id'>>,
        ): Promise<Todo | null> {
        const [updatedTodo] = await db
            .update(todosTable)
            .set(updates)
            .where(eq(todosTable.id, id))
            .returning();

        return updatedTodo ?? null;
        }

        export async function deleteTodo(id: number): Promise<Todo | null> {
        const [deletedTodo] = await db
            .delete(todosTable)
            .where(eq(todosTable.id, id))
            .returning();

        return deletedTodo ?? null;
        }

// Tool mapping
const tools: Record<string, (...args: any[]) => Promise<any>> = {
    getAllTodos,
    createTodo,
    searchTodos,
    updateTodo,
    deleteTodo,
};

// Helper function to parse AI response
function parseAIResponse(text: string): { type: string; [key: string]: any } | null {
    try {
        // Try to find JSON in the response - handle multiple JSON objects
        const jsonMatches = text.match(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g);
        if (jsonMatches) {
            // Try each JSON match
            for (const match of jsonMatches) {
                try {
                    const parsed = JSON.parse(match);
                    if (parsed.type) {
                        return parsed;
                    }
                } catch (e) {
                    continue;
                }
            }
            // If no match has type, return the first one
            return JSON.parse(jsonMatches[0]);
        }
        // Try parsing the entire text as JSON
        return JSON.parse(text);
    } catch (error) {
        // Try to extract JSON from code blocks
        const codeBlockMatch = text.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
        if (codeBlockMatch) {
            try {
                return JSON.parse(codeBlockMatch[1]);
            } catch (e) {
                // ignore
            }
        }
        return null;
    }
}

// Main agent loop
async function runAgent() {
    const rl = readline.createInterface({ input, output });
    const messages: any[] = [];

    console.log('AI Todo Assistant - Type "exit" to quit\n');

    while (true) {
        try {
            const query = await rl.question('>> ');
            
            if (query.toLowerCase() === 'exit') {
                console.log('Goodbye!');
                break;
            }

            // Manual test commands
            if (query.toLowerCase().startsWith('test create:')) {
                const title = query.substring('test create:'.length).trim();
                if (title) {
                    try {
                        const testTodo = await createTodo({
                            title,
                            description: 'Test todo',
                            isCompleted: false,
                        });
                        console.log('✅ Test todo created:', JSON.stringify(testTodo, null, 2));
                        continue;
                    } catch (error: any) {
                        console.error('❌ Test create failed:', error.message);
                        console.error('Full error:', error);
                        continue;
                    }
                }
            }

            if (query.toLowerCase() === 'list todos' || query.toLowerCase() === 'list') {
                try {
                    const todos = await getAllTodos();
                    console.log(`\n📋 Found ${todos.length} todos:`);
                    todos.forEach(todo => {
                        console.log(`  - [${todo.id}] ${todo.title} ${todo.isCompleted ? '✓' : '○'}`);
                    });
                    console.log();
                    continue;
                } catch (error: any) {
                    console.error('❌ Failed to list todos:', error.message);
                    continue;
                }
            }

            const userMessage = {
                type: 'user',
                user: query,
            };

            messages.push({
                role: 'user',
                parts: [{ text: JSON.stringify(userMessage) }],
            });

            // Agent reasoning loop
            while (true) {
                const result = await model.generateContent({ contents: messages });
                const response = result.response;
                const text = response.text();
                
                // Add AI response to messages
                messages.push({
                    role: 'model',
                    parts: [{ text }],
                });

                // Parse the response
                const parsed = parseAIResponse(text);
                
                if (!parsed) {
                    // If we can't parse, just output the text
                    console.log('AI response (unparsed):', text);
                    break;
                }

                console.log('Parsed AI response:', JSON.stringify(parsed, null, 2));
                const { type } = parsed;

                if (type === 'plan') {
                    // Just continue to next iteration
                    continue;
                } else if (type === 'action') {
                    const { function: functionName, input: functionInput } = parsed;
                    
                    console.log(`🔧 Action detected: $  {functionName}`);
                    console.log(`📥 Input received:`, JSON.stringify(functionInput, null, 2));
                    
                    if (!functionName || !tools[functionName]) {
                        console.error(`❌ Unknown function: ${functionName}`);
                        const observation = {
                            type: 'observation',
                            observation: `Error: Unknown function "${functionName}"`,
                        };
                        messages.push({
                            role: 'user',
                            parts: [{ text: JSON.stringify(observation) }],
                        });
                        continue;
                    }

                    try {
                        // Execute the tool             
                        let result;
                        if (functionName === 'createTodo') {
                            // Map completed to isCompleted
                            const todoInput: any = { ...functionInput };
                            if ('completed' in todoInput) {
                                todoInput.isCompleted = todoInput.completed;
                                delete todoInput.completed;
                            }
                            // Ensure required fields are present
                            if (!todoInput.title) {
                                throw new Error('Title is required for creating a todo');
                            }
                            // Remove fields that are auto-generated or have defaults
                            delete todoInput.id;
                            delete todoInput.createdAt;
                            // Ensure isCompleted has a default if not provided
                            if (todoInput.isCompleted === undefined) {
                                todoInput.isCompleted = false;
                            }
                            console.log('Creating todo with input:', JSON.stringify(todoInput, null, 2));
                            result = await tools[functionName](todoInput);
                            console.log('Todo created successfully:', JSON.stringify(result, null, 2));
                        } else if (functionName === 'updateTodo') {
                            const { id, ...updates } = functionInput;
                            if ('completed' in updates) {
                                updates.isCompleted = updates.completed;
                                delete updates.completed;
                            }
                            result = await tools[functionName](id, updates);
                        } else if (functionName === 'deleteTodo') {
                            // deleteTodo takes id as a number
                            const id = typeof functionInput === 'number' ? functionInput : functionInput.id || functionInput;
                            result = await tools[functionName](id);
                        } else if (functionName === 'searchTodos') {
                            // searchTodos takes query as a string
                            const query = typeof functionInput === 'string' ? functionInput : functionInput.query || functionInput;
                            result = await tools[functionName](query);
                        } else {
                            result = await tools[functionName]();
                        }

                        const observation = {
                            type: 'observation',
                            observation: JSON.stringify(result),
                        };
                        console.log(`✅ Tool executed successfully, sending observation back to AI`);
                        messages.push({
                            role: 'user',
                            parts: [{ text: JSON.stringify(observation) }],
                        });
                    } catch (error: any) {
                        console.error('Tool execution error:', error);
                        const observation = {
                            type: 'observation',
                            observation: `Error: ${error.message || 'Unknown error occurred'}`,
                        };
                        messages.push({
                            role: 'user',
                            parts: [{ text: JSON.stringify(observation) }],
                        });
                    }
                } else if (type === 'observation') {
                    // Continue to next iteration
                    continue;
                } else if (type === 'output') {
                    // Output the final response and break
                    console.log(parsed.output || text);
                    break;
                } else {
                    // Unknown type, just output and break
                    console.log(text);
                    break;
                }
            }
        } catch (error: any) {
            console.error('Error:', error.message);
        }
    }

    rl.close();
}

// Run the agent
runAgent().catch(console.error);