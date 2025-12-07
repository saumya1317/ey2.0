import React from 'react';
import { AgentType } from '../types';
import { Briefcase, UserCheck, ShieldCheck, FileText } from 'lucide-react';

interface AgentBadgeProps {
  type: AgentType;
  isActive?: boolean;
}

export const AgentBadge: React.FC<AgentBadgeProps> = ({ type, isActive = false }) => {
  const getAgentConfig = (type: AgentType) => {
    switch (type) {
      case AgentType.SALES:
        return { color: 'bg-pink-100 text-pink-700 border-pink-200', icon: Briefcase, label: 'Sales Agent' };
      case AgentType.VERIFICATION:
        return { color: 'bg-yellow-100 text-yellow-700 border-yellow-200', icon: UserCheck, label: 'Verification' };
      case AgentType.UNDERWRITING:
        return { color: 'bg-purple-100 text-purple-700 border-purple-200', icon: ShieldCheck, label: 'Underwriting' };
      case AgentType.SANCTION:
        return { color: 'bg-green-100 text-green-700 border-green-200', icon: FileText, label: 'Sanction' };
      default:
        return { color: 'bg-gray-100 text-gray-700 border-gray-200', icon: Briefcase, label: 'System' };
    }
  };

  const config = getAgentConfig(type);
  const Icon = config.icon;

  return (
    <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full border ${config.color} ${isActive ? 'ring-2 ring-offset-1 ring-offset-white ring-gray-400 font-bold' : 'opacity-70 grayscale'}`}>
      <Icon size={14} />
      <span className="text-xs">{config.label}</span>
    </div>
  );
};