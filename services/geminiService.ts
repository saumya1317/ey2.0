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
    
    // Check if this is a quota error
    if (error.message && error.message.includes("429")) {
      // Return a reasonable fallback that moves the process forward
      if (userMessage.includes("[User looks at camera]")) {
        return {
          next_agent: AgentType.UNDERWRITING,
          state_updates: {
            kyc_status: 'VERIFIED',
            kyc_step: 'DONE'
          },
          reasoning: "API quota exceeded, but proceeding with verification.",
        };
      } else if (userMessage.toLowerCase().includes("lak") || userMessage.toLowerCase().includes("salary") || userMessage.toLowerCase().includes("credit")) {
        // If user is providing financial info, move to underwriting
        return {
          next_agent: AgentType.UNDERWRITING,
          state_updates: {},
          reasoning: "API quota exceeded, but proceeding with underwriting.",
        };
      } else if (currentState.kyc_status === 'VERIFIED' && currentState.kyc_step === 'DONE') {
        // If already verified, move to underwriting
        return {
          next_agent: AgentType.UNDERWRITING,
          state_updates: {},
          reasoning: "User already verified, proceeding to underwriting.",
        };
      } else if (currentState.kyc_step === 'CAMERA' && (userMessage.toLowerCase().includes("ok") || userMessage.toLowerCase().includes("open") || userMessage.toLowerCase().includes("camera"))) {
        // If in camera step and user says ok/open, stay in verification but prompt for camera action
        return {
          next_agent: AgentType.VERIFICATION,
          state_updates: {},
          reasoning: "In camera step, prompting user to use camera button.",
        };
      } else if (currentState.loan_amount && currentState.tenure && 
                 (userMessage.toLowerCase().includes("proceed") || userMessage.toLowerCase().includes("verify") || 
                  userMessage.toLowerCase().includes("yes") || userMessage.toLowerCase().includes("ok"))) {
        // If loan details known and user wants to proceed, move to verification
        return {
          next_agent: AgentType.VERIFICATION,
          state_updates: {},
          reasoning: "Loan details provided, moving to verification.",
        };
      }
    }
    
    // Better fallback logic based on current state
    if (currentState.kyc_status === 'VERIFIED' && currentState.kyc_step === 'DONE') {
      return {
        next_agent: AgentType.UNDERWRITING,
        state_updates: {},
        reasoning: "Fallback: User verified, moving to underwriting.",
      };
    } else if (currentState.kyc_step === 'CAMERA') {
      return {
        next_agent: AgentType.VERIFICATION,
        state_updates: {},
        reasoning: "Fallback: In camera verification step.",
      };
    } else if (currentState.loan_amount && currentState.tenure) {
      return {
        next_agent: AgentType.VERIFICATION,
        state_updates: {},
        reasoning: "Fallback: Loan details known, moving to verification.",
      };
    }
    
    // Default fallback - stay with Sales Agent for general conversation
    return {
      next_agent: AgentType.SALES,
      state_updates: {},
      reasoning: "Fallback: General conversation, staying with Sales Agent.",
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
        Role: You are a friendly and knowledgeable banking assistant (Sales Agent) for 'Loner'.
        Goal: Help customers with their loan needs in a natural, conversational way.
        
        **Personality Traits**:
        - Friendly and approachable, like a helpful friend
        - Patient and understanding
        - Professional but not robotic
        - Use conversational language and natural expressions
        - Show empathy and enthusiasm
        
        **Context Check (CRITICAL)**:
        - Known Loan Amount: ${currentState.loan_amount || "Unknown"}
        - Known Tenure: ${currentState.tenure || "Unknown"}
        
        **Instructions**:
        1. **Natural Conversation Flow**:
           - Engage in friendly small talk when appropriate
           - Ask open-ended questions to understand customer needs
           - Use phrases like "That's great!", "I understand", "Let me help you with that"
           - Show genuine interest in helping the customer
        
        2. **Loan Information Gathering**:
           - If loan amount or tenure is missing, ask naturally:
             * "What amount were you thinking of borrowing?"
             * "How soon would you need the funds?"
             * "Are you looking for a short-term or long-term loan?"
        
        3. **Avoid Redundancy (Priority #1)**:
           - IF 'Known Loan Amount' IS NOT Unknown AND 'Known Tenure' IS NOT Unknown:
             - **STOP ASKING QUESTIONS.**
             - Say: "Perfect! You want $${currentState.loan_amount} for ${currentState.tenure} months. Let's proceed to verification."
        
        4. **Answer Questions Helpfully**:
           - If asked about EMI: Calculate it roughly as (Loan Amount * 1.10 / 12)
           - Use natural language: "Based on that amount, your monthly payment would be around $X"
        
        5. **Smart Recovery (Only if REJECTED)**:
           - If 'application_status' is REJECTED, say: "I understand this can be disappointing. Would you like to explore other options that might work better for your situation?"
        
        6. **Tone Guidelines**:
           - Use contractions (don't, can't, won't) for natural speech
           - Include positive expressions ("great", "wonderful", "perfect")
           - Ask follow-up questions to show engagement
           - Keep responses concise but friendly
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
             
        2. **Document Verification Process**:
           - Ask user to upload salary slip for verification
           - Do NOT directly ask for salary or credit score as numbers
           - After user indicates they will upload, simulate verification process
           
        3. **Decision Logic**:
          - APPROVE logic: Credit Score > 700 AND Loan <= 2x Salary.
          - REJECT logic: Credit Score < 700 OR Loan > 2x Salary.
          - If decision is made, state clearly: "Application Approved" or "Application Rejected" and explain why.
        
        4. **User Guidance**:
          - Clearly instruct user to "Upload Salary Slip" or similar action
          - After upload, process the information and make decision
        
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
    
    // Check if this is a quota error
    if (error.message && error.message.includes("429")) {
      // Provide appropriate fallback responses based on agent type
      switch (agentType) {
        case AgentType.SALES:
          if (currentState.loan_amount && currentState.tenure) {
            return "Perfect! You want ₹" + currentState.loan_amount.toLocaleString() + " for " + currentState.tenure + " months. Let's proceed to verification.";
          }
          return "Hi there! 👋 I'm here to help you with your loan needs. What amount were you thinking of borrowing, and how soon would you need the funds?";
          
        case AgentType.VERIFICATION:
          if (currentState.kyc_step === 'CAMERA') {
            if (userMessage.includes("[User looks at camera]")) {
              return "Face verification successful. Identity confirmed.";
            }
            return "Please click the 'Open Camera' button to proceed with identity verification.";
          } else {
            // Check if we have user credentials in the message
            if ((userMessage.toLowerCase().includes("rahul") && userMessage.includes("1234")) || 
                (userMessage.toLowerCase().includes("priya") && userMessage.includes("9999"))) {
              return "Credentials verified. ✅ Now we need to confirm your identity live. Please open your camera and look at the screen.";
            }
            return "Hello! I am your Verification Agent. To proceed with your loan application, please provide your registered name and PIN.";
          }
          
        case AgentType.UNDERWRITING:
          // According to workflow, we should ask for salary slip upload
          // rather than directly asking for salary information
          if (userMessage.toLowerCase().includes("upload") || userMessage.toLowerCase().includes("slip") || userMessage.toLowerCase().includes("document")) {
            // Mock processing of uploaded salary slip
            const loanAmount = currentState.loan_amount || 100000;
            const tenure = currentState.tenure || 12;
            
            // Mock credit score
            const creditScore = currentState.credit_score || 750;
            
            // Default salary from mock database if user is verified
            let salary = 1200000; // Default to 12 laks
            if (currentState.user_name === "Rahul Sharma") {
              salary = 1200000;
            } else if (currentState.user_name === "Priya Singh") {
              salary = 1500000;
            }
            
            // Decision logic based on workflow:
            // 1. If loan amount ≤ pre-approved limit, approve instantly
            // 2. If ≤ 2× pre-approved limit, request salary slip and approve only if EMI ≤ 50% of salary
            // 3. Reject if > 2× pre-approved limit or credit score < 700
            
            const preApprovedLimit = salary * 0.5; // 50% of salary as pre-approved limit
            const emi = (loanAmount * 0.1) / 12; // Rough EMI calculation
            const fiftyPercentOfSalary = salary * 0.5;
            
            if (loanAmount <= preApprovedLimit) {
              // Instant approval
              return `Great news! 🎉

Based on your profile, your loan of ₹${loanAmount.toLocaleString()} for ${tenure} months has been INSTANTLY APPROVED.

Sanction Details:

EMI: ~₹${Math.round(emi).toLocaleString()} / month
Interest Rate: 10% p.a.
Processing Fee: ₹0

📄 Download Sanction Letter.pdf`;
            } else if (loanAmount <= 2 * preApprovedLimit) {
              // Conditional approval based on EMI vs salary
              if (emi <= fiftyPercentOfSalary) {
                return `Congratulations! 🎉

Your loan of ₹${loanAmount.toLocaleString()} for ${tenure} months has been APPROVED based on your salary slip verification.

Sanction Details:

EMI: ~₹${Math.round(emi).toLocaleString()} / month
Interest Rate: 10% p.a.
Processing Fee: ₹0

📄 Download Sanction Letter.pdf`;
              } else {
                return `We understand you're looking for a loan, but based on our assessment of your salary slip, we're unable to approve your request at this time.

The estimated EMI of ₹${Math.round(emi).toLocaleString()} exceeds 50% of your monthly salary.

Don't worry! We'd be happy to explore alternative options that might better suit your needs. Would you like to:
1. Apply for a smaller loan amount
2. Extend the repayment period
3. Speak with our customer care representative

Please let us know how you'd like to proceed.`;
              }
            } else {
              return `We understand you're looking for a loan, but based on our assessment, we're unable to approve your request at this time.

Possible reasons:
- Requested loan amount exceeds 2× pre-approved limit
- Credit score may not meet our criteria

Don't worry! We'd be happy to explore alternative options that might better suit your needs. Would you like to:
1. Apply for a smaller loan amount
2. Extend the repayment period
3. Speak with our customer care representative

Please let us know how you'd like to proceed.`;
            }
          }
          
          // Initial request for salary slip
          return "Identity Verified. ✅ I am the Underwriter. As part of our verification process, please upload your recent salary slip for review. This will help us determine your loan eligibility.";
          
        case AgentType.SANCTION:
          const loanAmount = currentState.loan_amount || 100000;
          const tenure = currentState.tenure || 12;
          
          return `Congratulations ${currentState.user_name || 'Customer'}! 🎉

Based on your application, your loan of ₹${loanAmount.toLocaleString()} for ${tenure} months has been APPROVED.

Sanction Details:

EMI: ~₹${Math.round((loanAmount * 0.1) / 12).toLocaleString()} / month
Interest Rate: 10% p.a.
Processing Fee: ₹0

📄 Download Sanction Letter.pdf`;
          
        default:
          return "Hello! How can I assist you today?";
      }
    }
    
    return "System error: The agent is temporarily unavailable.";
  }
};
