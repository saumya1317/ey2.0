import { AgentState, AgentType, Message, RouterResponse } from "../types";

// Mock database of users
const MOCK_USERS = [
  { name: "Rahul Sharma", pin: "1234", creditScore: 750 },
  { name: "Priya Singh", pin: "9999", creditScore: 800 }
];

/**
 * Mock Router (Master Agent) that determines the next active agent and extracts state updates
 * based on the conversation history and current state.
 */
export const routeMessage = async (
  history: Message[],
  currentState: AgentState,
  userMessage: string
): Promise<RouterResponse> => {
  console.log("Mock Router called with:", { currentState, userMessage });
  
  const state_updates: Partial<AgentState> = {};
  let next_agent = currentState.application_status === 'APPROVED' ? AgentType.SANCTION : AgentType.SALES;
  let reasoning = "";

  // Parse user message for key information
  const lowerMessage = userMessage.toLowerCase();
  
  // Extract loan amount
  const loanAmountMatch = userMessage.match(/(\d+(?:,\d+)*)/);
  if (loanAmountMatch) {
    // Handle "laks" notation
    let amountStr = loanAmountMatch[1];
    if (lowerMessage.includes("lak") || lowerMessage.includes("lacs")) {
      // Convert "12 laks" to 1200000
      const numericPart = parseFloat(amountStr.replace(/,/g, ''));
      if (!isNaN(numericPart)) {
        state_updates.loan_amount = numericPart * 100000;
      }
    } else {
      // Regular number
      const amount = parseFloat(amountStr.replace(/,/g, ''));
      if (!isNaN(amount)) {
        state_updates.loan_amount = amount;
      }
    }
  }
  
  // Extract tenure
  const tenureMatch = userMessage.match(/(\d+)\s*(month|year|yr)s?/i);
  if (tenureMatch) {
    let tenure = parseInt(tenureMatch[1]);
    if (tenureMatch[2].toLowerCase().startsWith('year')) {
      tenure *= 12; // Convert years to months
    }
    state_updates.tenure = tenure;
  }
  
  // Extract salary
  const salaryMatch = userMessage.match(/(?:salary|income).*?(\d+(?:,\d+)*)|(?:₹|rs\.?)?\s*(\d+(?:,\d+)*)\s*(?:per month|monthly|p\.m\.)/i);
  if (salaryMatch) {
    const salaryStr = salaryMatch[1] || salaryMatch[2];
    if (salaryStr) {
      // Handle "laks" notation for salary
      let salaryValue = parseFloat(salaryStr.replace(/,/g, ''));
      if (lowerMessage.includes("lak") || lowerMessage.includes("lacs")) {
        salaryValue *= 100000;
      }
      state_updates.salary = salaryValue;
    }
  }
  
  // Extract credit score
  const creditScoreMatch = userMessage.match(/(?:credit.*?score|score).*?(\d+)|(\d+)\s*(?:credit.*?score|score)/i);
  if (creditScoreMatch) {
    const score = parseInt(creditScoreMatch[1] || creditScoreMatch[2]);
    if (!isNaN(score) && score >= 300 && score <= 850) {
      state_updates.credit_score = score;
    }
  }

  // Agent routing logic
  if (currentState.application_status === 'APPROVED') {
    next_agent = AgentType.SANCTION;
    reasoning = "Application is approved, routing to Sanction Agent.";
  } else if (currentState.kyc_status === 'VERIFIED' && currentState.kyc_step === 'DONE') {
    next_agent = AgentType.UNDERWRITING;
    reasoning = "KYC verified, routing to Underwriting Agent.";
    
    // Set default credit score if user is verified and we have them in our mock DB
    if (!state_updates.credit_score && currentState.user_name) {
      const user = MOCK_USERS.find(u => u.name === currentState.user_name);
      if (user) {
        state_updates.credit_score = user.creditScore;
      }
    }
  } else if (currentState.kyc_step === 'CAMERA' && userMessage.includes("[User looks at camera]")) {
    next_agent = AgentType.UNDERWRITING;
    state_updates.kyc_status = 'VERIFIED';
    state_updates.kyc_step = 'DONE';
    reasoning = "User completed camera verification, routing to Underwriting Agent.";
  } else if (currentState.kyc_step === 'LOGIN') {
    // Check for valid credentials
    const nameMatch = userMessage.match(/([A-Z][a-z]+(?:\s[A-Z][a-z]+)*)/);
    const pinMatch = userMessage.match(/\b\d{4}\b/);
    
    if (nameMatch && pinMatch) {
      const name = nameMatch[1];
      const pin = pinMatch[0];
      
      const user = MOCK_USERS.find(u => 
        u.name.toLowerCase().includes(name.toLowerCase()) && u.pin === pin
      );
      
      if (user) {
        next_agent = AgentType.VERIFICATION;
        state_updates.user_name = user.name;
        state_updates.kyc_step = 'CAMERA';
        reasoning = "Valid credentials provided, moving to camera verification.";
      } else {
        next_agent = AgentType.VERIFICATION;
        reasoning = "Invalid credentials provided.";
      }
    } else {
      next_agent = AgentType.VERIFICATION;
      reasoning = "Waiting for credentials.";
    }
  } else if (state_updates.loan_amount && state_updates.tenure) {
    // Check if we have all loan details and user wants to proceed
    if (lowerMessage.includes("proceed") || lowerMessage.includes("verify") || 
        lowerMessage.includes("yes") || lowerMessage.includes("ok")) {
      next_agent = AgentType.VERIFICATION;
      reasoning = "Loan details provided and user wants to proceed, routing to Verification Agent.";
    } else if (currentState.kyc_status !== 'VERIFIED') {
      next_agent = AgentType.SALES;
      reasoning = "Loan details collected, waiting for user confirmation to proceed.";
    }
  }

  // Underwriting logic - check eligibility
  if (next_agent === AgentType.UNDERWRITING || 
      (currentState.kyc_status === 'VERIFIED' && state_updates.salary)) {
    
    const loanAmount = state_updates.loan_amount || currentState.loan_amount || 0;
    const salary = state_updates.salary || currentState.salary || 0;
    const creditScore = state_updates.credit_score || currentState.credit_score || 0;
    
    // If we have salary input, check eligibility
    if (salary > 0) {
      const isEligible = (loanAmount <= 2 * salary) && (creditScore > 700 || (!creditScore && currentState.user_name));
      
      if (isEligible) {
        state_updates.application_status = 'APPROVED';
        next_agent = AgentType.SANCTION;
        reasoning = "User is eligible for the loan, routing to Sanction Agent.";
      } else {
        state_updates.application_status = 'REJECTED';
        next_agent = AgentType.SALES;
        reasoning = "User is not eligible for the loan, routing back to Sales Agent.";
      }
    }
  }

  console.log("Mock Router returning:", { next_agent, state_updates, reasoning });
  
  return {
    next_agent,
    state_updates,
    reasoning
  };
};

/**
 * Mock function that generates the actual conversational response from the selected Agent.
 */
export const generateAgentResponse = async (
  agentType: AgentType,
  history: Message[],
  currentState: AgentState,
  userMessage: string
): Promise<string> => {
  console.log("Mock Agent Response called for:", agentType);
  
  switch (agentType) {
    case AgentType.SALES:
      if (currentState.loan_amount && currentState.tenure) {
        return "Perfect! You want ₹" + currentState.loan_amount.toLocaleString() + " for " + currentState.tenure + " months. Let's proceed to verification.";
      }
      return "Welcome to Loner! I'm your Sales Agent. We offer personal loans. How much would you like to borrow and for how many months?";
      
    case AgentType.VERIFICATION:
      if (currentState.kyc_step === 'CAMERA') {
        if (userMessage.includes("[User looks at camera]")) {
          return "Face verification successful. Identity confirmed.";
        }
        return "Please click the 'Open Camera' button to proceed with identity verification.";
      } else {
        // Check credentials
        const nameMatch = userMessage.match(/([A-Z][a-z]+(?:\s[A-Z][a-z]+)*)/);
        const pinMatch = userMessage.match(/\b\d{4}\b/);
        
        if (nameMatch && pinMatch) {
          const name = nameMatch[1];
          const pin = pinMatch[0];
          
          const user = MOCK_USERS.find(u => 
            u.name.toLowerCase().includes(name.toLowerCase()) && u.pin === pin
          );
          
          if (user) {
            return "Credentials verified. ✅ Now we need to confirm your identity live. Please open your camera and look at the screen.";
          } else {
            return "Invalid Name or PIN. Please try again.";
          }
        }
        return "Hello! I am your Verification Agent. To proceed with your loan application, please provide your registered name and PIN.";
      }
      
    case AgentType.UNDERWRITING:
      const loanAmount = currentState.loan_amount || 0;
      const salary = currentState.salary || 0;
      const creditScore = currentState.credit_score || 0;
      
      if (salary > 0 && creditScore > 0) {
        const isEligible = (loanAmount <= 2 * salary) && (creditScore > 700);
        
        if (isEligible) {
          return `Congratulations ${currentState.user_name}! 🎉

Based on your salary of ₹${salary.toLocaleString()}, your loan of ₹${loanAmount.toLocaleString()} for ${currentState.tenure} months has been APPROVED.

Sanction Details:

EMI: ~₹${Math.round((loanAmount * 0.1) / 12).toLocaleString()} / month
Interest Rate: 10% p.a.
Processing Fee: ₹0

📄 Download Sanction Letter.pdf`;
        } else {
          return `Unfortunately, your loan application has been REJECTED.

Reason: ${creditScore <= 700 ? 'Credit score too low' : 'Income insufficient for requested loan amount'}.

Would you like to reapply with different terms?`;
        }
      }
      return "Identity Verified. ✅ I am the Underwriter. Please provide your Monthly Salary and current Credit Score.";
      
    case AgentType.SANCTION:
      if (currentState.application_status === 'APPROVED') {
        const loanAmount = currentState.loan_amount || 0;
        const salary = currentState.salary || 0;
        const tenure = currentState.tenure || 12;
        
        return `Congratulations ${currentState.user_name}! 🎉

Based on your salary of ₹${salary.toLocaleString()}, your loan of ₹${loanAmount.toLocaleString()} for ${tenure} months has been APPROVED.

Sanction Details:

EMI: ~₹${Math.round((loanAmount * 0.1) / 12).toLocaleString()} / month
Interest Rate: 10% p.a.
Processing Fee: ₹0

📄 Download Sanction Letter.pdf`;
      }
      return "Your loan application is being processed.";
      
    default:
      return "Hello! How can I assist you today?";
  }
};