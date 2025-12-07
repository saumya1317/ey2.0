import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AgentState, AgentType, INITIAL_STATE, Message, Language, AppMode } from './types';
import { routeMessage, generateAgentResponse } from './services/geminiService';
import { generateSanctionLetter } from './services/pdfService';
import { StateSidebar } from './components/StateSidebar';
import { AgentBadge } from './components/AgentBadge';
import { Send, Bot, User, Loader2, Camera, X, Mic, MicOff, Volume2, Languages, MessageSquare, AudioLines, PhoneOff } from 'lucide-react';

// Declaration for Web Speech API
declare global {
  interface Window {
    webkitSpeechRecognition: any;
    SpeechRecognition: any;
  }
}

const App = () => {
  // Application Mode State
  const [appMode, setAppMode] = useState<AppMode>('LANDING');

  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      role: 'model',
      sender: AgentType.SALES,
      content: "Welcome to Loner! I'm your Sales Agent. We offer personal loans up to $50,000. How can I help you today?",
      timestamp: new Date()
    }
  ]);
  const [inputText, setInputText] = useState('');
  const [liveTranscript, setLiveTranscript] = useState(''); // Real-time speech preview
  const [isLoading, setIsLoading] = useState(false);
  const [activeAgent, setActiveAgent] = useState<AgentType>(AgentType.SALES);
  const [agentState, setAgentState] = useState<AgentState>(INITIAL_STATE);
  const [reasoning, setReasoning] = useState<string | null>(null);
  
  // Camera State
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  
  // Voice & Language State
  const [voiceStatus, setVoiceStatus] = useState<'IDLE' | 'LISTENING' | 'PROCESSING' | 'SPEAKING'>('IDLE');
  const recognitionRef = useRef<any>(null);
  
  // Refs for State Access inside Event Listeners (Prevent Stale Closures)
  const appModeRef = useRef(appMode);
  const voiceStatusRef = useRef(voiceStatus);
  const isLoadingRef = useRef(isLoading);
  const recognitionRefInstance = useRef<any>(null); // Keep track of instance

  // Update refs whenever state changes
  useEffect(() => {
    appModeRef.current = appMode;
    voiceStatusRef.current = voiceStatus;
    isLoadingRef.current = isLoading;
  }, [appMode, voiceStatus, isLoading]);
  
  // Ref to track if PDF was already generated for this approval session
  const hasGeneratedPdf = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, reasoning, voiceStatus, liveTranscript]);

  // Effect to handle PDF generation when Approved by Sanction Agent
  useEffect(() => {
    if (
      activeAgent === AgentType.SANCTION &&
      agentState.application_status === 'APPROVED' &&
      !hasGeneratedPdf.current &&
      agentState.user_name &&
      agentState.loan_amount
    ) {
      hasGeneratedPdf.current = true;
      const tenure = agentState.tenure || 12; // Default to 12 if not negotiated
      generateSanctionLetter(agentState.user_name, agentState.loan_amount, tenure);
    }

    // Reset flag if status changes back
    if (agentState.application_status !== 'APPROVED') {
      hasGeneratedPdf.current = false;
    }
  }, [activeAgent, agentState]);

  // --- Voice Logic Helpers ---

  const startListening = useCallback(() => {
    if (!recognitionRefInstance.current) return;
    
    try {
      // If already started, do nothing
      if (voiceStatusRef.current === 'LISTENING') return;
      
      recognitionRefInstance.current.start();
    } catch (e) {
      // Ignore errors if already started
      console.log("Start listening error/info:", e);
    }
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRefInstance.current) {
      recognitionRefInstance.current.stop();
    }
  }, []);

  // Initialize Speech Recognition
  useEffect(() => {
    if (typeof window !== 'undefined' && ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window)) {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      const recognition = new SpeechRecognition();
      recognitionRefInstance.current = recognition;
      
      recognition.continuous = false; // We want it to stop after a sentence to process
      recognition.interimResults = true;

      recognition.onstart = () => {
        setVoiceStatus('LISTENING');
        setLiveTranscript('');
      };

      recognition.onresult = (event: any) => {
        let interim = '';
        let final = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            final += event.results[i][0].transcript;
          } else {
            interim += event.results[i][0].transcript;
          }
        }

        if (interim) setLiveTranscript(interim);

        if (final) {
           // If we are in voice mode, trigger send immediately
           if (appModeRef.current === 'VOICE') {
             setLiveTranscript(final);
             handleSendMessage(final); 
           } else {
             setInputText(final);
           }
        }
      };

      recognition.onerror = (event: any) => {
        console.error("Speech recognition error", event.error);
        if (event.error === 'no-speech' && appModeRef.current === 'VOICE' && voiceStatusRef.current === 'LISTENING') {
            // Silence detected, just restart to keep loop open
            stopListening();
            // The onend handler will restart it
        } else {
            setVoiceStatus('IDLE');
        }
      };
      
      recognition.onend = () => {
        // Critical Logic: Decide what to do when mic stops
        const isVoiceMode = appModeRef.current === 'VOICE';
        const isProcessing = isLoadingRef.current; // Check ref, not state!
        
        // If we are processing, DO NOT go to IDLE. Stay as is (Processing/Speaking handled elsewhere)
        if (isProcessing) return;

        // If we are in Voice Mode and not processing, it means we stopped due to silence or error.
        // RESTART to maintain "Continuous Loop" (Call-to-Call feel)
        if (isVoiceMode && !isProcessing) {
            // Small delay to prevent CPU thrashing
            setTimeout(() => {
                // Check refs again before restarting
                if (appModeRef.current === 'VOICE' && !isLoadingRef.current && voiceStatusRef.current !== 'SPEAKING') {
                    startListening(); 
                }
            }, 300);
        } else {
            setVoiceStatus('IDLE');
        }
      };
    }
  }, [startListening, stopListening]); // Dependency array stable

  // Update Recognition Language
  useEffect(() => {
    if (recognitionRefInstance.current) {
      let langCode = 'en-US';
      if (agentState.language === 'Hindi') langCode = 'hi-IN';
      if (agentState.language === 'Spanish') langCode = 'es-ES';
      recognitionRefInstance.current.lang = langCode;
    }
  }, [agentState.language]);

  const speakText = (text: string, onComplete?: () => void) => {
    if (appModeRef.current === 'TEXT') {
      if (onComplete) onComplete();
      return;
    }
    
    window.speechSynthesis.cancel();
    
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    let selectedVoice = null;
    
    if (agentState.language === 'Hindi') {
      selectedVoice = voices.find(v => v.lang.includes('hi'));
    } else if (agentState.language === 'Spanish') {
      selectedVoice = voices.find(v => v.lang.includes('es'));
    }
    if (selectedVoice) utterance.voice = selectedVoice;
    
    setVoiceStatus('SPEAKING');

    utterance.onend = () => {
      setVoiceStatus('IDLE');
      if (onComplete) onComplete();
    };

    utterance.onerror = () => {
      setVoiceStatus('IDLE');
      if (onComplete) onComplete();
    };
    
    window.speechSynthesis.speak(utterance);
  };

  // --- Main Chat Logic ---

  const handleSendMessage = async (text: string = inputText, attachment?: string) => {
    const content = text.trim();
    if (!content || isLoadingRef.current) return;

    // 1. Update State to Loading/Processing IMMEDIATELY
    setIsLoading(true);
    if (appModeRef.current === 'VOICE') {
        setVoiceStatus('PROCESSING');
    }

    // 2. Stop Listening (Clean up mic)
    // Note: onend will fire, but checks isLoadingRef which is now TRUE, so it won't reset to IDLE
    stopListening();
    window.speechSynthesis.cancel();

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      sender: 'User',
      content: content,
      timestamp: new Date(),
      attachment: attachment
    };

    setMessages(prev => [...prev, userMsg]);
    setInputText('');
    setLiveTranscript('');
    setReasoning(null);

    try {
      // 3. Master Agent (Router) Logic
      const routerResponse = await routeMessage(messages, agentState, userMsg.content);
      
      setAgentState(prev => ({ ...prev, ...routerResponse.state_updates }));
      setActiveAgent(routerResponse.next_agent);
      setReasoning(routerResponse.reasoning);

      await new Promise(resolve => setTimeout(resolve, 800));

      // 4. Specific Agent Logic
      const updatedState = { ...agentState, ...routerResponse.state_updates };
      const agentResponseText = await generateAgentResponse(
        routerResponse.next_agent, 
        [...messages, userMsg], 
        updatedState, 
        userMsg.content
      );

      const agentMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: 'model',
        sender: routerResponse.next_agent,
        content: agentResponseText,
        timestamp: new Date()
      };

      setMessages(prev => [...prev, agentMsg]);
      
      // 5. Auto-Speak & Loop
      const isEnteringCameraStep = 
         routerResponse.next_agent === AgentType.VERIFICATION && 
         updatedState.kyc_step === 'CAMERA' && 
         updatedState.kyc_status !== 'VERIFIED';

      speakText(agentResponseText, () => {
        // Only restart loop if we are NOT entering camera mode
        if (appModeRef.current === 'VOICE' && !isEnteringCameraStep) {
          startListening();
        }
      });

    } catch (error) {
      console.error("Error in loop:", error);
      const errorMsg: Message = {
        id: Date.now().toString(),
        role: 'model',
        sender: AgentType.MASTER,
        content: "System Error: Unable to process request. Please try again.",
        timestamp: new Date()
      };
      setMessages(prev => [...prev, errorMsg]);
      setVoiceStatus('IDLE');
    } finally {
      setIsLoading(false);
    }
  };

  // Camera handling
  const startCamera = async () => {
    stopListening();
    window.speechSynthesis.cancel();
    setVoiceStatus('IDLE');
    
    setIsCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error("Error accessing camera:", err);
      alert("Could not access camera. Please allow camera permissions.");
      setIsCameraOpen(false);
    }
  };

  const stopCamera = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
    }
    setIsCameraOpen(false);
    
    // Resume voice if in voice mode
    if (appModeRef.current === 'VOICE') {
      setTimeout(() => startListening(), 500);
    }
  };

  const captureImage = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
    }
    setIsCameraOpen(false);
    handleSendMessage("[User looks at camera]", "Simulated Image Data");
  };

  const handleLanguageChange = (lang: Language) => {
    setAgentState(prev => ({ ...prev, language: lang }));
  };

  const enterMode = (mode: AppMode) => {
    setAppMode(mode);
    if (mode === 'VOICE') {
      const initialGreeting = messages[0].content;
      speakText(initialGreeting, () => {
        startListening();
      });
    } else {
      stopListening();
      window.speechSynthesis.cancel();
    }
  };

  // --- Landing Screen ---
  if (appMode === 'LANDING') {
    return (
      <div className="flex h-screen w-full bg-pink-50 items-center justify-center p-4">
        <div className="max-w-4xl w-full bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col md:flex-row min-h-[500px]">
          
          <div className="md:w-1/2 bg-pink-600 p-10 flex flex-col justify-between text-white relative overflow-hidden">
            <div className="relative z-10">
              <div className="w-16 h-16 bg-white text-pink-600 rounded-2xl flex items-center justify-center text-2xl font-bold shadow-lg mb-6">LO</div>
              <h1 className="text-4xl font-bold mb-4">Loner AI</h1>
              <p className="text-pink-100 text-lg opacity-90">Experience the future of banking with our Multi-Agent Loan System. Verified, secure, and instant.</p>
            </div>
            
            <div className="relative z-10 mt-8 space-y-2">
              <div className="flex items-center gap-3 bg-pink-500/30 p-3 rounded-lg backdrop-blur-sm">
                 <Languages size={20} />
                 <span>English • Hindi • Spanish</span>
              </div>
            </div>

            <div className="absolute top-0 right-0 w-64 h-64 bg-pink-500 rounded-full blur-3xl -mr-16 -mt-16 opacity-50"></div>
            <div className="absolute bottom-0 left-0 w-64 h-64 bg-pink-700 rounded-full blur-3xl -ml-16 -mb-16 opacity-50"></div>
          </div>

          <div className="md:w-1/2 p-10 flex flex-col justify-center items-center gap-8">
             <div className="text-center">
               <h2 className="text-2xl font-bold text-gray-800 mb-2">Choose Your Experience</h2>
               <p className="text-gray-500">How would you like to interact with us today?</p>
             </div>

             <div className="grid grid-cols-1 gap-4 w-full max-w-sm">
                
                <button 
                  onClick={() => enterMode('VOICE')}
                  className="group relative overflow-hidden p-6 rounded-2xl border-2 border-pink-100 hover:border-pink-500 bg-white hover:bg-pink-50 transition-all shadow-sm hover:shadow-xl text-left flex items-center gap-4"
                >
                  <div className="w-12 h-12 rounded-full bg-pink-100 text-pink-600 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <AudioLines size={24} />
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-900 text-lg">Voice Chat</h3>
                    <p className="text-xs text-gray-500">Hands-free call experience.</p>
                  </div>
                </button>

                <button 
                  onClick={() => enterMode('TEXT')}
                  className="group relative overflow-hidden p-6 rounded-2xl border-2 border-gray-100 hover:border-gray-400 bg-white hover:bg-gray-50 transition-all shadow-sm hover:shadow-xl text-left flex items-center gap-4"
                >
                  <div className="w-12 h-12 rounded-full bg-gray-100 text-gray-600 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <MessageSquare size={24} />
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-900 text-lg">Text Chat</h3>
                    <p className="text-xs text-gray-500">Traditional typing interface.</p>
                  </div>
                </button>

             </div>

             <div className="flex gap-2 text-sm text-gray-400">
               {(['English', 'Hindi', 'Spanish'] as Language[]).map(lang => (
                 <button 
                   key={lang}
                   onClick={() => handleLanguageChange(lang)}
                   className={`px-3 py-1 rounded-full border transition-colors ${agentState.language === lang ? 'bg-pink-100 border-pink-200 text-pink-700' : 'border-transparent hover:bg-gray-50'}`}
                 >
                   {lang}
                 </button>
               ))}
             </div>
          </div>
        </div>
      </div>
    );
  }

  // --- Main Layout ---
  return (
    <div className="flex h-screen bg-pink-50 overflow-hidden relative">
      
      {/* Camera Modal */}
      {isCameraOpen && (
        <div className="absolute inset-0 z-50 bg-black bg-opacity-95 flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl overflow-hidden shadow-2xl relative">
            <button 
              onClick={stopCamera} 
              className="absolute top-4 right-4 p-2 bg-gray-100 rounded-full hover:bg-gray-200 z-10"
            >
              <X size={20} className="text-gray-600" />
            </button>
            
            <div className="aspect-[4/3] bg-black relative">
               <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover transform scale-x-[-1]" />
               <div className="absolute inset-0 border-4 border-pink-500/30 pointer-events-none rounded-lg"></div>
            </div>
            
            <div className="p-6 flex flex-col items-center gap-4">
              <h3 className="text-lg font-bold text-gray-800">Face Verification</h3>
              <p className="text-sm text-center text-gray-500">Please look directly at the camera to verify your identity.</p>
              <button 
                onClick={captureImage}
                className="w-16 h-16 rounded-full border-4 border-pink-600 bg-pink-100 flex items-center justify-center hover:bg-pink-200 transition-colors shadow-lg animate-pulse"
              >
                <div className="w-12 h-12 bg-pink-600 rounded-full"></div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Chat Area */}
      <div className="flex-1 flex flex-col h-full max-w-5xl mx-auto w-full shadow-2xl bg-white my-0 lg:my-6 lg:rounded-2xl lg:border border-gray-200 overflow-hidden">
        
        {/* Header */}
        <div className="bg-white border-b border-gray-100 p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
             <div className="w-10 h-10 bg-pink-600 rounded-lg flex items-center justify-center text-white font-bold shadow-pink-200 shadow-lg">LO</div>
             <div>
                <h1 className="text-lg font-bold text-gray-900 hidden md:block">Loner {appMode === 'VOICE' ? 'Voice' : 'Chat'}</h1>
                <h1 className="text-lg font-bold text-gray-900 md:hidden">Loner</h1>
                <p className="text-xs text-gray-500 hidden md:block">Multi-Agent System • {appMode === 'VOICE' ? 'Continuous Conversation' : 'Text Interface'}</p>
             </div>
          </div>
          
          <div className="flex items-center gap-3">
            <div className="relative group">
               <button className="flex items-center gap-2 px-3 py-2 bg-gray-50 hover:bg-gray-100 rounded-lg text-sm font-medium text-gray-700 transition-colors">
                  <Languages size={16} />
                  <span className="hidden sm:inline">{agentState.language}</span>
               </button>
               <div className="absolute right-0 top-full mt-2 w-32 bg-white rounded-lg shadow-xl border border-gray-100 hidden group-hover:block z-20">
                  {(['English', 'Hindi', 'Spanish'] as Language[]).map(lang => (
                    <button 
                      key={lang}
                      onClick={() => handleLanguageChange(lang)}
                      className={`w-full text-left px-4 py-2 text-sm hover:bg-gray-50 ${agentState.language === lang ? 'text-pink-600 font-bold' : 'text-gray-600'}`}
                    >
                      {lang}
                    </button>
                  ))}
               </div>
            </div>

             <button 
               onClick={() => {
                 stopListening();
                 window.speechSynthesis.cancel();
                 setAppMode('LANDING');
               }}
               className="p-2 rounded-lg bg-gray-50 hover:bg-gray-100 text-gray-600 flex items-center gap-2 px-3"
               title="End Session"
             >
               <PhoneOff size={16} />
               <span className="text-xs font-bold hidden md:inline">End Session</span>
             </button>

            <div className="hidden md:flex gap-2 border-l border-gray-200 pl-3">
              <AgentBadge type={activeAgent} isActive={true} />
            </div>
          </div>
        </div>

        {/* Chat List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-6 bg-pink-50/30 scrollbar-hide">
          {messages.map((msg) => (
            <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`flex max-w-[90%] md:max-w-[80%] gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
                
                <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${msg.role === 'user' ? 'bg-pink-500' : 'bg-white border border-gray-200'}`}>
                  {msg.role === 'user' ? <User size={16} className="text-white" /> : <Bot size={16} className="text-pink-600" />}
                </div>

                <div className="flex flex-col gap-1">
                   {msg.role !== 'user' && (
                     <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">{msg.sender}</span>
                     </div>
                   )}
                   <div className={`p-4 rounded-2xl text-sm leading-relaxed shadow-sm ${
                     msg.role === 'user' 
                       ? 'bg-pink-600 text-white rounded-tr-none' 
                       : 'bg-white text-gray-800 border border-gray-100 rounded-tl-none'
                   }`}>
                     {msg.content}
                     {msg.attachment && (
                        <div className="mt-2 text-xs opacity-75 italic flex items-center gap-1">
                          <Camera size={12} /> {msg.attachment}
                        </div>
                     )}
                   </div>
                </div>

              </div>
            </div>
          ))}

          {reasoning && isLoading && (
            <div className="flex justify-start w-full animate-in fade-in duration-300">
               <div className="flex max-w-[80%] gap-3">
                 <div className="w-8 h-8"></div>
                 <div className="bg-gray-100 border border-gray-200 p-3 rounded-xl rounded-tl-none text-xs text-gray-500 italic flex items-center gap-2">
                    <Loader2 size={12} className="animate-spin" />
                    <span>Master Agent Routing: {reasoning}</span>
                 </div>
               </div>
            </div>
          )}
          
          <div ref={messagesEndRef} />
        </div>

        {/* Footer Area */}
        <div className="p-4 bg-white border-t border-gray-100 min-h-[80px]">
           
           {activeAgent === AgentType.VERIFICATION && agentState.kyc_step === 'CAMERA' ? (
             <button 
               onClick={startCamera}
               className="w-full py-4 bg-pink-600 text-white font-bold rounded-xl shadow-lg shadow-pink-200 hover:bg-pink-700 hover:shadow-xl transition-all flex items-center justify-center gap-2 animate-pulse"
             >
               <Camera size={24} />
               <span>Open Camera to Verify Identity</span>
             </button>
           ) : appMode === 'VOICE' ? (
             <div className="flex flex-col items-center justify-center gap-4 py-2 w-full">
                
                <div className="h-6 mb-2">
                  {liveTranscript && (
                    <div className="text-gray-500 text-sm font-medium animate-pulse">
                      "{liveTranscript}"
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-6">
                  <div 
                    onClick={voiceStatus === 'IDLE' ? startListening : stopListening}
                    className={`cursor-pointer flex items-center justify-center w-20 h-20 rounded-full transition-all duration-300 ${
                    voiceStatus === 'LISTENING' ? 'bg-pink-500 shadow-xl shadow-pink-200 scale-110' :
                    voiceStatus === 'SPEAKING' ? 'bg-green-500 shadow-xl shadow-green-200' :
                    voiceStatus === 'PROCESSING' ? 'bg-purple-500 shadow-xl shadow-purple-200 animate-spin' :
                    'bg-gray-200'
                  }`}>
                    {voiceStatus === 'LISTENING' && <Mic size={32} className="text-white" />}
                    {voiceStatus === 'SPEAKING' && <Volume2 size={32} className="text-white animate-pulse" />}
                    {voiceStatus === 'PROCESSING' && <Loader2 size={32} className="text-white" />}
                    {voiceStatus === 'IDLE' && <MicOff size={32} className="text-gray-500" />}
                  </div>
                </div>

                <div className="text-center">
                   <span className="text-lg font-bold text-gray-800 block">
                     {voiceStatus === 'LISTENING' ? "Listening..." :
                      voiceStatus === 'SPEAKING' ? "Agent Speaking..." :
                      voiceStatus === 'PROCESSING' ? "Processing..." :
                      "Tap Circle to Start"}
                   </span>
                </div>
             </div>
           ) : (
             <div className="relative flex items-center gap-2">
               <div className="relative flex-1">
                  <input
                    type="text"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => { if(e.key === 'Enter') handleSendMessage(); }}
                    placeholder={
                      activeAgent === AgentType.VERIFICATION && agentState.kyc_step === 'LOGIN' ? "Enter Name & PIN..." :
                      `Type in ${agentState.language}...`
                    }
                    className="w-full bg-gray-50 border border-gray-200 text-gray-900 text-sm rounded-full focus:ring-2 focus:ring-pink-500 focus:border-transparent block pl-5 pr-12 py-3.5 shadow-sm transition-all"
                    disabled={isLoading}
                    autoFocus
                  />
                  <button 
                    onClick={() => handleSendMessage()}
                    disabled={isLoading || !inputText.trim()}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-pink-600 rounded-full text-white hover:bg-pink-700 disabled:opacity-50 disabled:hover:bg-pink-600 transition-colors"
                  >
                    <Send size={18} />
                  </button>
               </div>
             </div>
           )}
           
           <p className="text-[10px] text-center text-gray-400 mt-2">
             AI Agents can make mistakes. Please verify information. {activeAgent === AgentType.VERIFICATION && agentState.kyc_step === 'LOGIN' && "(Hint: Use Rahul Sharma / 1234)"}
           </p>
        </div>

      </div>

      <div className="hidden lg:block h-full py-6 pr-6">
        <div className="h-full rounded-2xl shadow-xl overflow-hidden">
          <StateSidebar state={agentState} activeAgent={activeAgent} />
        </div>
      </div>

    </div>
  );
};

export default App;