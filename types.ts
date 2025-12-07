export enum AgentType {
  MASTER = 'MASTER',
  SALES = 'SALES',
  VERIFICATION = 'VERIFICATION',
  UNDERWRITING = 'UNDERWRITING',
  SANCTION = 'SANCTION'
}

export type Language = 'English' | 'Hindi' | 'Spanish';

export type AppMode = 'LANDING' | 'TEXT' | 'VOICE';

export interface AgentState {
  user_name: string | null;
  loan_amount: number | null;
  tenure: number | null; // Tenure in months
  salary: number | null;
  credit_score: number | null;
  kyc_status: 'PENDING' | 'IN_PROGRESS' | 'VERIFIED' | 'FAILED';
  kyc_step?: 'LOGIN' | 'CAMERA' | 'DONE'; // Tracks the 2-step KYC flow
  application_status: 'NEW' | 'NEGOTIATING' | 'VERIFYING' | 'UNDERWRITING' | 'APPROVED' | 'REJECTED';
  language: Language;
}

export interface Message {
  id: string;
  role: 'user' | 'model' | 'system';
  sender: AgentType | 'User';
  content: string;
  timestamp: Date;
  attachment?: string; // For image previews
}

export interface RouterResponse {
  next_agent: AgentType;
  state_updates: Partial<AgentState>;
  reasoning: string;
}

// Initial state constant
export const INITIAL_STATE: AgentState = {
  user_name: null,
  loan_amount: null,
  tenure: null,
  salary: null,
  credit_score: null,
  kyc_status: 'PENDING',
  kyc_step: 'LOGIN',
  application_status: 'NEW',
  language: 'English',
};