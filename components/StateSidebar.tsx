import React from 'react';
import { AgentState, AgentType } from '../types';
import { User, DollarSign, CreditCard, Activity, FileCheck, AlertCircle, Calendar } from 'lucide-react';
import { AgentBadge } from './AgentBadge';

interface StateSidebarProps {
  state: AgentState;
  activeAgent: AgentType;
}

export const StateSidebar: React.FC<StateSidebarProps> = ({ state, activeAgent }) => {
  return (
    <div className="w-80 bg-white border-l border-gray-200 h-full flex flex-col overflow-y-auto">
      <div className="p-6 border-b border-gray-100">
        <h2 className="text-lg font-semibold text-gray-900 mb-1">Live State Graph</h2>
        <p className="text-sm text-gray-500">Real-time variables tracked by the Master Agent.</p>
      </div>

      <div className="p-6 space-y-6">
        
        {/* Active Agent Indicator */}
        <div>
          <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Active Node</h3>
          <div className="flex flex-wrap gap-2">
            {[AgentType.SALES, AgentType.VERIFICATION, AgentType.UNDERWRITING, AgentType.SANCTION].map((agent) => (
              <AgentBadge key={agent} type={agent} isActive={activeAgent === agent} />
            ))}
          </div>
        </div>

        <hr className="border-gray-100" />

        {/* State Variables */}
        <div>
           <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Context Variables</h3>
           <div className="space-y-4">
              
              <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                <div className="flex items-center gap-2 mb-1">
                  <User size={16} className="text-pink-500" />
                  <span className="text-xs font-medium text-gray-600">User Name</span>
                </div>
                <div className="text-sm font-semibold text-gray-900">{state.user_name || "Unknown"}</div>
              </div>

              <div className="flex gap-2">
                  <div className="bg-gray-50 p-3 rounded-lg border border-gray-100 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <DollarSign size={16} className="text-green-500" />
                      <span className="text-xs font-medium text-gray-600">Amount</span>
                    </div>
                    <div className="text-sm font-semibold text-gray-900">
                      {state.loan_amount ? `$${state.loan_amount.toLocaleString()}` : "-"}
                    </div>
                  </div>

                  <div className="bg-gray-50 p-3 rounded-lg border border-gray-100 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <Calendar size={16} className="text-pink-400" />
                      <span className="text-xs font-medium text-gray-600">Tenure</span>
                    </div>
                    <div className="text-sm font-semibold text-gray-900">
                      {state.tenure ? `${state.tenure} mo` : "-"}
                    </div>
                  </div>
              </div>

              <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                <div className="flex items-center gap-2 mb-1">
                  <Activity size={16} className="text-purple-500" />
                  <span className="text-xs font-medium text-gray-600">Salary</span>
                </div>
                <div className="text-sm font-semibold text-gray-900">
                   {state.salary ? `$${state.salary.toLocaleString()}/mo` : "Not Verified"}
                </div>
              </div>

              <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                <div className="flex items-center gap-2 mb-1">
                  <CreditCard size={16} className="text-pink-600" />
                  <span className="text-xs font-medium text-gray-600">Credit Score</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-sm font-semibold text-gray-900">
                    {state.credit_score || "N/A"}
                  </div>
                  {state.credit_score && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${state.credit_score > 700 ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                      {state.credit_score > 700 ? 'Good' : 'Risk'}
                    </span>
                  )}
                </div>
              </div>

              <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                 <div className="flex items-center gap-2 mb-1">
                  <FileCheck size={16} className="text-orange-500" />
                  <span className="text-xs font-medium text-gray-600">KYC Status</span>
                </div>
                 <div className={`text-sm font-semibold ${state.kyc_status === 'VERIFIED' ? 'text-green-600' : 'text-orange-600'}`}>
                   {state.kyc_status}
                 </div>
              </div>

           </div>
        </div>

        {/* Application Status */}
        <div className={`p-4 rounded-xl border ${state.application_status === 'APPROVED' ? 'bg-green-50 border-green-200' : 'bg-pink-50 border-pink-200'}`}>
           <div className="flex items-center gap-2 mb-1">
              <AlertCircle size={16} className={state.application_status === 'APPROVED' ? 'text-green-600' : 'text-pink-600'} />
              <span className={`text-xs font-bold uppercase ${state.application_status === 'APPROVED' ? 'text-green-800' : 'text-pink-800'}`}>
                Application Status
              </span>
           </div>
           <div className="text-lg font-bold text-gray-900 mt-1">{state.application_status}</div>
           {state.application_status === 'APPROVED' && (
             <div className="mt-2 text-xs text-green-700 bg-green-100 px-2 py-1 rounded inline-block">Loan Approved</div>
           )}
        </div>

      </div>
    </div>
  );
};