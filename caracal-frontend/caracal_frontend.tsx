import React, { useState, useEffect, useRef } from 'react';
import { Activity, Wifi, Shield, Zap, Filter, Download, Play, Square, AlertTriangle, RefreshCw } from 'lucide-react';

const CARACAL = () => {
  const [packets, setPackets] = useState([]);
  const [stats, setStats] = useState({
    total_packets: 0,
    protocols: {},
    data_transferred: 0,
    threats: 0
  });
  const [isCapturing, setIsCapturing] = useState(false);
  const [filter, setFilter] = useState('ALL');
  const [selectedPacket, setSelectedPacket] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState('disconnected');
  const [interfaces, setInterfaces] = useState([]);
  const [selectedInterface, setSelectedInterface] = useState('');
  const wsRef = useRef(null);
  
  // Backend connection
  const BACKEND_URL = 'http://localhost:8000';
  const WS_URL = 'ws://localhost:8000/ws/packets';
  
  // Fetch available interfaces on mount
  useEffect(() => {
    fetchInterfaces();
    checkBackendStatus();
  }, []);
  
  const checkBackendStatus = async () => {
    try {
      const response = await fetch(BACKEND_URL);
      if (response.ok) {
        setConnectionStatus('connected');
      } else {
        setConnectionStatus('error');
      }
    } catch (error) {
      setConnectionStatus('error');
    }
  };
  
  const fetchInterfaces = async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/interfaces`);
      const data = await response.json();
      if (data.interfaces && data.interfaces.length > 0) {
        setInterfaces(data.interfaces);
        setSelectedInterface(data.interfaces[0].name);
      }
    } catch (error) {
      console.error('Failed to fetch interfaces:', error);
    }
  };
  
  // WebSocket connection
  const connectWebSocket = () => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      return;
    }
    
    const ws = new WebSocket(WS_URL);
    
    ws.onopen = () => {
      console.log('✓ WebSocket connected');
      setConnectionStatus('connected');
    };
    
    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        
        if (message.type === 'packet') {
          const packet = message.data;
          setPackets(prev => [packet, ...prev].slice(0, 100));
        } else if (message.type === 'stats') {
          setStats(message.data);
        } else if (message.type === 'connected') {
          console.log('Connected to CARACAL backend');
        }
      } catch (error) {
        console.error('WebSocket message error:', error);
      }
    };
    
    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
      setConnectionStatus('error');
    };
    
    ws.onclose = () => {
      console.log('WebSocket closed');
      setConnectionStatus('disconnected');
      wsRef.current = null;
    };
    
    wsRef.current = ws;
  };
  
  const startCapture = async () => {
    try {
      // Start capture via REST API
      const response = await fetch(`${BACKEND_URL}/capture/start?interface=${selectedInterface}`, {
        method: 'POST'
      });
      
      if (response.ok) {
        setIsCapturing(true);
        setPackets([]);
        setStats({ total_packets: 0, protocols: {}, data_transferred: 0, threats: 0 });
        
        // Connect WebSocket for streaming
        connectWebSocket();
      } else {
        alert('Failed to start capture. Make sure you run the backend as Administrator!');
      }
    } catch (error) {
      console.error('Failed to start capture:', error);
      alert('Cannot connect to backend. Is the server running?');
    }
  };
  
  const stopCapture = async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/capture/stop`, {
        method: 'POST'
      });
      
      if (response.ok) {
        setIsCapturing(false);
        if (wsRef.current) {
          wsRef.current.close();
        }
      }
    } catch (error) {
      console.error('Failed to stop capture:', error);
    }
  };
  
  const exportData = () => {
    const dataStr = JSON.stringify({
      stats,
      packets: packets,
      timestamp: new Date().toISOString()
    }, null, 2);
    
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `caracal-capture-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };
  
  const filteredPackets = filter === 'ALL' 
    ? packets 
    : packets.filter(p => p.protocol === filter);
  
  const formatBytes = (bytes) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  };
  
  const getProtocolColor = (protocol) => {
    const colors = {
      HTTP: 'bg-blue-600',
      HTTPS: 'bg-blue-700',
      DNS: 'bg-purple-600',
      TCP: 'bg-green-600',
      UDP: 'bg-cyan-600',
      TLS: 'bg-yellow-600',
      ICMP: 'bg-orange-600',
      ARP: 'bg-pink-600',
      OTHER: 'bg-slate-600'
    };
    return colors[protocol] || colors.OTHER;
  };
  
  // Get unique protocols for filter buttons
  const availableProtocols = ['ALL', ...Object.keys(stats.protocols).filter(p => stats.protocols[p] > 0)];
  
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white p-6">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-gradient-to-br from-orange-500 to-red-600 rounded-lg flex items-center justify-center">
              <Zap className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-3xl font-bold bg-gradient-to-r from-orange-400 to-red-500 bg-clip-text text-transparent">
                CARACAL
              </h1>
              <p className="text-slate-400 text-sm flex items-center gap-2">
                Network Protocol Analyzer v0.1
                <span className={`px-2 py-0.5 rounded text-xs font-semibold ${
                  connectionStatus === 'connected' ? 'bg-green-600' :
                  connectionStatus === 'error' ? 'bg-red-600' : 'bg-slate-600'
                }`}>
                  {connectionStatus === 'connected' ? '● Connected' : 
                   connectionStatus === 'error' ? '● Backend Offline' : '● Disconnected'}
                </span>
              </p>
            </div>
          </div>
          <div className="flex gap-3 items-center">
            {!isCapturing && interfaces.length > 0 && (
              <select
                value={selectedInterface}
                onChange={(e) => setSelectedInterface(e.target.value)}
                className="px-4 py-3 bg-slate-700 rounded-lg font-semibold text-sm border border-slate-600 focus:outline-none focus:ring-2 focus:ring-orange-500"
              >
                {interfaces.map(iface => (
                  <option key={iface.name} value={iface.name}>
                    {iface.name} {iface.description && `- ${iface.description}`}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={isCapturing ? stopCapture : startCapture}
              disabled={connectionStatus !== 'connected'}
              className={`flex items-center gap-2 px-6 py-3 rounded-lg font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                isCapturing 
                  ? 'bg-red-600 hover:bg-red-700' 
                  : 'bg-green-600 hover:bg-green-700'
              }`}
            >
              {isCapturing ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {isCapturing ? 'Stop Capture' : 'Start Capture'}
            </button>
            <button 
              onClick={exportData}
              disabled={packets.length === 0}
              className="flex items-center gap-2 px-6 py-3 bg-slate-700 hover:bg-slate-600 rounded-lg font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
            <button 
              onClick={checkBackendStatus}
              className="flex items-center gap-2 px-4 py-3 bg-slate-700 hover:bg-slate-600 rounded-lg transition-all"
              title="Check backend status"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
        <p className="text-slate-400 italic">"Hear what others can't. See what's hidden. Strike with precision."</p>
      </div>
      
      {/* Connection Warning */}
      {connectionStatus === 'error' && (
        <div className="mb-6 bg-red-900/30 border border-red-700 rounded-xl p-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-6 h-6 text-red-400" />
            <div>
              <p className="font-semibold text-red-300">Backend Not Connected</p>
              <p className="text-sm text-red-200 mt-1">
                Make sure the Python server is running: <code className="bg-black/30 px-2 py-1 rounded">python caracal_server.py</code>
              </p>
            </div>
          </div>
        </div>
      )}
      
      {/* Stats Dashboard */}
      <div className="grid grid-cols-4 gap-4 mb-6">
        <div className="bg-slate-800/50 backdrop-blur rounded-xl p-4 border border-slate-700">
          <div className="flex items-center gap-3 mb-2">
            <Activity className="w-5 h-5 text-blue-400" />
            <span className="text-slate-400 text-sm">Total Packets</span>
          </div>
          <p className="text-3xl font-bold">{stats.total_packets?.toLocaleString() || 0}</p>
        </div>
        
        <div className="bg-slate-800/50 backdrop-blur rounded-xl p-4 border border-slate-700">
          <div className="flex items-center gap-3 mb-2">
            <Wifi className="w-5 h-5 text-green-400" />
            <span className="text-slate-400 text-sm">Data Transferred</span>
          </div>
          <p className="text-3xl font-bold">{formatBytes(stats.data_transferred || 0)}</p>
        </div>
        
        <div className="bg-slate-800/50 backdrop-blur rounded-xl p-4 border border-slate-700">
          <div className="flex items-center gap-3 mb-2">
            <Shield className="w-5 h-5 text-purple-400" />
            <span className="text-slate-400 text-sm">Active Protocols</span>
          </div>
          <p className="text-3xl font-bold">{Object.keys(stats.protocols || {}).filter(k => stats.protocols[k] > 0).length}</p>
        </div>
        
        <div className="bg-slate-800/50 backdrop-blur rounded-xl p-4 border border-slate-700">
          <div className="flex items-center gap-3 mb-2">
            <AlertTriangle className="w-5 h-5 text-red-400" />
            <span className="text-slate-400 text-sm">Threats Detected</span>
          </div>
          <p className="text-3xl font-bold text-red-400">{stats.threats || 0}</p>
        </div>
      </div>
      
      {/* Protocol Breakdown */}
      <div className="bg-slate-800/50 backdrop-blur rounded-xl p-4 border border-slate-700 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <Filter className="w-5 h-5 text-orange-400" />
          <span className="font-semibold">Protocol Breakdown</span>
        </div>
        <div className="flex gap-2 flex-wrap">
          {availableProtocols.map(proto => (
            <button
              key={proto}
              onClick={() => setFilter(proto)}
              className={`px-4 py-2 rounded-lg font-medium transition-all ${
                filter === proto 
                  ? 'bg-orange-600 text-white' 
                  : 'bg-slate-700 hover:bg-slate-600 text-slate-300'
              }`}
            >
              {proto} {proto !== 'ALL' && stats.protocols?.[proto] ? `(${stats.protocols[proto]})` : ''}
            </button>
          ))}
        </div>
      </div>
      
      {/* Packet List */}
      <div className="bg-slate-800/50 backdrop-blur rounded-xl border border-slate-700 overflow-hidden">
        <div className="p-4 border-b border-slate-700">
          <h3 className="font-semibold text-lg">Live Packet Capture</h3>
          <p className="text-sm text-slate-400">
            Showing {filteredPackets.length} packets
            {isCapturing && <span className="ml-2 text-green-400">● Live</span>}
          </p>
        </div>
        
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-900/50">
              <tr className="text-left text-sm text-slate-400">
                <th className="p-3">Time</th>
                <th className="p-3">Source</th>
                <th className="p-3">Destination</th>
                <th className="p-3">Protocol</th>
                <th className="p-3">Length</th>
                <th className="p-3">Info</th>
              </tr>
            </thead>
            <tbody>
              {filteredPackets.length === 0 ? (
                <tr>
                  <td colSpan="6" className="p-8 text-center text-slate-500">
                    {isCapturing ? 'Capturing... waiting for packets' : 'Click "Start Capture" to begin monitoring'}
                  </td>
                </tr>
              ) : (
                filteredPackets.map(packet => (
                  <tr
                    key={packet.id}
                    onClick={() => setSelectedPacket(packet)}
                    className={`border-t border-slate-700 hover:bg-slate-700/50 cursor-pointer transition-colors ${
                      packet.threat ? 'bg-red-900/20' : ''
                    }`}
                  >
                    <td className="p-3 text-sm text-slate-400">
                      {new Date(packet.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="p-3 text-sm font-mono">{packet.source}</td>
                    <td className="p-3 text-sm font-mono">{packet.destination}</td>
                    <td className="p-3">
                      <span className={`px-2 py-1 rounded text-xs font-semibold ${getProtocolColor(packet.protocol)}`}>
                        {packet.protocol}
                      </span>
                    </td>
                    <td className="p-3 text-sm">{packet.length} bytes</td>
                    <td className="p-3 text-sm text-slate-300">
                      {packet.threat && <AlertTriangle className="w-4 h-4 text-red-400 inline mr-2" />}
                      {packet.info}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      
      {/* Packet Details Modal */}
      {selectedPacket && (
        <div 
          className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-6 z-50"
          onClick={() => setSelectedPacket(null)}
        >
          <div 
            className="bg-slate-800 rounded-xl p-6 max-w-2xl w-full border border-slate-700 max-h-[80vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="text-xl font-bold mb-4">Packet Details</h3>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-400">Frame Number:</span>
                <span className="font-mono">{selectedPacket.frame_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Timestamp:</span>
                <span className="font-mono">{new Date(selectedPacket.timestamp).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Source:</span>
                <span className="font-mono">{selectedPacket.source}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Destination:</span>
                <span className="font-mono">{selectedPacket.destination}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Protocol:</span>
                <span className="font-semibold">{selectedPacket.protocol}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Length:</span>
                <span>{selectedPacket.length} bytes</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Info:</span>
                <span>{selectedPacket.info}</span>
              </div>
              {selectedPacket.raw_protocols && (
                <div className="mt-4 p-3 bg-slate-900/50 rounded border border-slate-700">
                  <span className="text-slate-400 text-xs">Protocol Stack:</span>
                  <p className="font-mono text-xs mt-1">{selectedPacket.raw_protocols}</p>
                </div>
              )}
              {selectedPacket.threat && (
                <div className="mt-4 p-3 bg-red-900/30 border border-red-700 rounded">
                  <div className="flex items-center gap-2 text-red-400">
                    <AlertTriangle className="w-5 h-5" />
                    <span className="font-semibold">Potential Threat Detected</span>
                  </div>
                  <p className="text-sm mt-2 text-slate-300">
                    This packet has been flagged for unusual behavior. Further analysis recommended.
                  </p>
                </div>
              )}
            </div>
            <button
              onClick={() => setSelectedPacket(null)}
              className="mt-6 w-full bg-slate-700 hover:bg-slate-600 py-2 rounded-lg transition-all"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default CARACAL;