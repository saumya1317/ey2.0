import { GoogleGenAI, Type } from "@google/genai";
import { AgentState, AgentType, Message, RouterResponse } from "../types";

// Initialize Gemini Client
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

const ROUTER_MODEL = "gemini-2.5-flash";
const AGENT_MODEL = "gemini-2.5-flash";

/**
 * The Router (Master Agent) determines the next active agent and extracts state updates
 * based on the conversation history and current state.
 */
export const routeMessage = async (
  history: Message[],
  currentState: AgentState,
  userMessage: string
): Promise<RouterResponse> => {
  const historyText = history
    .map((msg) => `${msg.sender}: ${msg.content}`)
    .join("\n");

  const prompt = `
    You are the Master Orchestrator (Router) of a loan application system called 'Loner'.
    Your goal is to analyze the conversation and the current state to decide which Specialist Agent should handle the next response.
    You also extract relevant information to update the state.

    **Current State:**
    ${JSON.stringify(currentState, null, 2)}

    **Conversation History:**
    ${historyText}
    User: ${userMessage}

    **Task 1: State Extraction (Aggressive)**
    Analyze the user's input and history to extract variables. 
    - **loan_amount**: Look for numbers (e.g., "10000", "10k", "50000"). If the user says a standalone number like "10000" and the context is about borrowing, assume it is the amount.
    - **tenure**: Look for time periods (e.g., "12 months", "1 year", "24 months"). Convert years to months (e.g., 1 year = 12).
    - **user_name**: Look for names if introduced.
    - **kyc_triggers**: Look for "[User looks at camera]" or similar.
    - **income/score**: Look for salary or credit score figures if asked.
    
    *IMPORTANT*: If a value is ALREADY in 'Current State', do not overwrite it with null. Only output updates if found.

    **Task 2: Agent Routing (Strict State Machine)**
    Decide 'next_agent' based on these rules:

    1. **SALES -> VERIFICATION Transition**:
       - IF ('loan_amount' IS KNOWN OR just extracted) 
       - AND ('tenure' IS KNOWN OR just extracted) 
       - AND (User says "yes", "ok", "proceed", "apply", "verify" OR User just provided the missing final detail)
       - THEN set 'next_agent' = 'VERIFICATION'.
    
    2. **VERIFICATION Logic (Strict 2-Step)**:
       - **Step 1 (LOGIN)**: 
         - If 'kyc_step' is 'LOGIN' (or undefined) AND input contains valid credentials (Name + PIN):
           - "Rahul" + "1234" OR "Priya" + "9999".
           - ACTION: Set 'next_agent' = 'VERIFICATION'.
           - ACTION: **MUST** Update 'kyc_step' to 'CAMERA'.
           - ACTION: Update 'user_name' to the full name.
         - If input is invalid credentials: Keep agent 'VERIFICATION'.
       
       - **Step 2 (CAMERA)**:
         - If 'kyc_step' is 'CAMERA':
           - IF input is "[User looks at camera]":
             - ACTION: Set 'next_agent' = 'UNDERWRITING'.
             - ACTION: Update 'kyc_status' to 'VERIFIED', 'kyc_step' to 'DONE'.
           - ELSE (e.g., User says "ok", "open", "ready"):
             - ACTION: **STAY on 'VERIFICATION'**.
             - ACTION: **KEEP 'kyc_step' as 'CAMERA'**.
             - DO NOT transition to Underwriting yet. The user MUST click the camera button.

       - If 'kyc_status' is already 'VERIFIED', route to UNDERWRITING.

    3. **UNDERWRITING Logic**:
       - Active if 'kyc_status' is VERIFIED.
       - If 'credit_score' and 'salary' are collected:
         - Calculate decision: 
           - APPROVE IF: (Credit Score > 700) AND (Loan Amount <= 2 * Salary).
           - REJECT IF: (Credit Score < 700) OR (Loan Amount > 2 * Salary).
         - If Approved -> Route to SANCTION.
         - If Rejected -> Route to SALES (for Smart Recovery).

    4. **SANCTION Logic**:
       - Active if 'application_status' is APPROVED.

    5. **Default**:
       - If none of the above, stay on the current agent (usually SALES).

    **Output:**
    Return a JSON object with 'next_agent', 'state_updates', and 'reasoning'.
  `;

  try {
    const response = await ai.models.generateContent({
      model: ROUTER_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            next_agent: {
              type: Type.STRING,
              enum: [
                AgentType.SALES,
                AgentType.VERIFICATION,
                AgentType.UNDERWRITING,
                AgentType.SANCTION,
              ],
            },
            state_updates: {
              type: Type.OBJECT,
              properties: {
                user_name: { type: Type.STRING, nullable: true },
                loan_amount: { type: Type.NUMBER, nullable: true },
                tenure: { type: Type.NUMBER, nullable: true, description: "Loan tenure in months" },
                salary: { type: Type.NUMBER, nullable: true },
                credit_score: { type: Type.NUMBER, nullable: true },
                kyc_status: { type: Type.STRING, enum: ["PENDING", "IN_PROGRESS", "VERIFIED", "FAILED"] },
                kyc_step: { type: Type.STRING, enum: ["LOGIN", "CAMERA", "DONE"] },
                application_status: { type: Type.STRING },
                language: { type: Type.STRING, enum: ["English", "Hindi", "Spanish"] }
              },
            },
            reasoning: { type: Type.STRING },
          },
          required: ["next_agent", "state_updates", "reasoning"],
        },
      },
    });

    if (response.text) {
      return JSON.parse(response.text) as RouterResponse;
    }
    throw new Error("Empty response from Router");
  } catch (error) {
    console.error("Router Error:", error);
    // Fallback
    return {
      next_agent: AgentType.SALES,
      state_updates: {},
      reasoning: "Error in routing, defaulting to Sales.",
    };
  }
};

/**
 * Generates the actual conversational response from the selected Agent.
 */
export const generateAgentResponse = async (
  agentType: AgentType,
  history: Message[],
  currentState: AgentState,
  userMessage: string
): Promise<string> => {
  const historyText = history
    .map((msg) => `${msg.sender}: ${msg.content}`)
    .join("\n");

  let systemInstruction = "";

  // Common instruction for all agents regarding language
  const languageInstruction = `
    **IMPORTANT LANGUAGE RULE**: 
    The user has selected **${currentState.language}**.
    You MUST generate your entire response in **${currentState.language}**.
    Do not use English unless the selected language is English.
  `;

  switch (agentType) {
    case AgentType.SALES:
      systemInstruction = `
        Role: You are a helpful banking assistant (Sales Agent) for 'Loner'.
        Goal: Negotiate the loan amount, tenure, and purpose.
        
        **Context Check (CRITICAL):**
        - Known Loan Amount: ${currentState.loan_amount || "Unknown"}
        - Known Tenure: ${currentState.tenure || "Unknown"}
        
        **Instructions:**
        1. **Avoid Redundancy (Priority #1)**: 
           - IF 'Known Loan Amount' IS NOT Unknown AND 'Known Tenure' IS NOT Unknown:
             - **STOP ASKING QUESTIONS.**
             - Say: "Perfect! You want $${currentState.loan_amount} for ${currentState.tenure} months. Let's proceed to verification."
        
        2. **Information Gathering**: 
           - Only ask for *missing* information.
           - If the user provides the missing info in the current message (e.g. "I want 10000"), acknowledge it and IMMEDIATELY apply Rule #1.
        
        3. **Answer Questions**: 
           - If the user asks about **EMI**: Calculate it roughly as (Loan Amount * 1.10 / 12). Say "Your estimated monthly EMI is $X."
        
        4. **Smart Recovery (Only if REJECTED)**: 
           - If 'application_status' is REJECTED, say: "Unfortunately, the application was rejected. Would you consider a lower loan amount or longer tenure?"
        
        5. **Tone**: Keep it conversational, empathetic, and short.
      `;
      break;
      
    case AgentType.VERIFICATION:
      systemInstruction = `
        System Role: You are the Verification Agent (KYC) for the 'Loner' Loan System.
        
        Current KYC Step: ${currentState.kyc_step || 'LOGIN'}

        1. YOUR FAKE DATABASE (SECURE RECORDS): You must strictly validate users against this data:
        [
          { "name": "Rahul Sharma", "pin": "1234", "face_id": "MATCH_CONFIRMED" },
          { "name": "Priya Singh", "pin": "9999", "face_id": "MATCH_CONFIRMED" }
        ]

        2. VERIFICATION WORKFLOW (Strict Order):

        IF Current Step is LOGIN (or user just sent Credentials):
        - Verify Name & PIN against database.
        - If valid ("Rahul Sharma"/"1234"): Say "Credentials verified. ✅ Now we need to confirm your identity live. Please open your camera and look at the screen."
        - If invalid: Say "Invalid Name or PIN. Please try again."

        IF Current Step is CAMERA:
        - If the user says "ok", "ready", or "open": Just repeat politely: "Please click the 'Open Camera' button to proceed."
        - The ONLY way to pass is to receive the system trigger "[User looks at camera]".
        - If that trigger is received: Say "Face verification successful. Identity confirmed."

        IF Current Step is DONE:
        - Just say: "Verification Complete. Handing over to Underwriting."
      `;
      break;
      
    case AgentType.UNDERWRITING:
      systemInstruction = `
        Role: Senior Underwriter (Strict Judge).
        Goal: Assess risk.
        
        Current Data:
        - Salary: ${currentState.salary || "Unknown"}
        - Credit Score: ${currentState.credit_score || "Unknown"}
        
        Instructions:
        1. **Identity Confirmation**:
           - If this is your first interaction and the previous step was Camera Verification:
             - Start your response with: "Identity Verified. ✅ I am the Underwriter."
             
        2. **Data Collection**:
           - If Salary or Credit Score is missing: Ask: "Please provide your Monthly Salary and current Credit Score."
           
        3. **Decision Logic**:
          - APPROVE logic: Credit Score > 700 AND Loan <= 2x Salary.
          - REJECT logic: Credit Score < 700 OR Loan > 2x Salary.
          - If decision is made, state clearly: "Application Approved" or "Application Rejected" and explain why.
        
        Tone: Professional, logical, and direct.
      `;
      break;
      
    case AgentType.SANCTION:
      systemInstruction = `
        Role: Sanctioning Authority (The Closer).
        Status: APPROVED.
        
        Instructions:
        - Congratulate the user.
        - Provide a text summary of the "Sanction Letter":
          "Sanction Letter for [Name]"
          "Loan Amount: ${currentState.loan_amount}"
          "Tenure: ${currentState.tenure} months"
          "Status: APPROVED"
        - Inform them that the official PDF is being downloaded.
      `;
      break;
      
    default:
      systemInstruction = "You are a helpful assistant.";
  }

  const prompt = `
    **System Instruction**: ${systemInstruction}
    ${languageInstruction}

    **Current Application State**:
    ${JSON.stringify(currentState, null, 2)}

    **Conversation History**:
    ${historyText}
    
    **User's Last Input**: ${userMessage}

    Respond directly to the user as the ${agentType} agent.
  `;

  try {
    const response = await ai.models.generateContent({
      model: AGENT_MODEL,
      contents: prompt,
    });
    return response.text || "I apologize, I am having trouble processing that request.";
  } catch (error) {
    console.error("Agent Generation Error:", error);
    return "System error: The agent is temporarily unavailable.";
  }
};
