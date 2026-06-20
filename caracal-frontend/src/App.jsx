import React, { useState, useEffect, useRef } from 'react';
import { Activity, Wifi, Shield, Zap, Filter, Download, Play, Square, AlertTriangle, RefreshCw, Search, Settings, TrendingUp, Code } from 'lucide-react';
import './App.css';

function App() {
  const [packets, setPackets] = useState([]);
  const [stats, setStats] = useState({
    total_packets: 0,
    protocols: {},
    data_transferred: 0,
    threats: 0
  });
  const [isCapturing, setIsCapturing] = useState(false);
  const [filter, setFilter] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [bpfFilter, setBpfFilter] = useState('');
  const [selectedPacket, setSelectedPacket] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState('disconnected');
  const [interfaces, setInterfaces] = useState([]);
  const [selectedInterface, setSelectedInterface] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [showInterfaceSelector, setShowInterfaceSelector] = useState(false);
  const [showHexViewer, setShowHexViewer] = useState(false);
  const [showCharts, setShowCharts] = useState(true);
  const [captureLog, setCaptureLog] = useState([]);
  const wsRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);
  
  // Backend connection
  const BACKEND_URL = 'http://localhost:8000';
  const WS_URL = 'ws://localhost:8000/ws/packets';
  
  // Fetch available interfaces on mount
  useEffect(() => {
    fetchInterfaces();
    checkBackendStatus();
    connectWebSocket();
    
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
    };
  }, []);
  
  const addLog = (message, type = 'info') => {
    const log = {
      time: new Date().toLocaleTimeString(),
      message,
      type
    };
    setCaptureLog(prev => [log, ...prev].slice(0, 50));
  };
  
  const checkBackendStatus = async () => {
    try {
      const response = await fetch(BACKEND_URL);
      if (response.ok) {
        const data = await response.json();
        setConnectionStatus('connected');
        if (data.capturing) {
          setIsCapturing(true);
        }
        addLog('Backend connected', 'success');
      } else {
        setConnectionStatus('error');
        addLog('Backend connection failed', 'error');
      }
    } catch (error) {
      setConnectionStatus('error');
      addLog('Cannot reach backend server', 'error');
    }
  };
  
  const fetchInterfaces = async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/interfaces`);
      const data = await response.json();
      if (data.interfaces && data.interfaces.length > 0) {
        setInterfaces(data.interfaces);
        setSelectedInterface(data.interfaces[0].name);
        addLog(`Found ${data.interfaces.length} network interfaces`, 'info');
      }
    } catch (error) {
      console.error('Failed to fetch interfaces:', error);
      addLog('Failed to fetch interfaces', 'error');
    }
  };
  
  // WebSocket connection with auto-reconnect
  const connectWebSocket = () => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      return;
    }
    
    try {
      const ws = new WebSocket(WS_URL);
      
      ws.onopen = () => {
        console.log('✓ WebSocket connected');
        setConnectionStatus('connected');
        addLog('WebSocket connected', 'success');
        
        // Clear any reconnect timeout
        if (reconnectTimeoutRef.current) {
          clearTimeout(reconnectTimeoutRef.current);
        }
      };
      
      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          
          if (message.type === 'packet') {
            const packet = message.data;
            setPackets(prev => [packet, ...prev].slice(0, 500)); // Keep last 500 packets
          } else if (message.type === 'stats') {
            setStats(message.data);
          } else if (message.type === 'connected') {
            addLog('Connected to CARACAL backend', 'success');
          } else if (message.type === 'capture_started') {
            setIsCapturing(true);
            addLog(`Capture started on ${message.interface}`, 'success');
          } else if (message.type === 'capture_stopped') {
            setIsCapturing(false);
            addLog('Capture stopped', 'info');
          }
        } catch (error) {
          console.error('WebSocket message error:', error);
        }
      };
      
      ws.onerror = (error) => {
        console.error('WebSocket error:', error);
        setConnectionStatus('error');
        addLog('WebSocket error occurred', 'error');
      };
      
      ws.onclose = () => {
        console.log('WebSocket closed');
        setConnectionStatus('disconnected');
        wsRef.current = null;
        addLog('WebSocket disconnected', 'warning');
        
        // Auto-reconnect after 3 seconds
        reconnectTimeoutRef.current = setTimeout(() => {
          console.log('Attempting to reconnect...');
          connectWebSocket();
        }, 3000);
      };
      
      wsRef.current = ws;
    } catch (error) {
      console.error('Failed to create WebSocket:', error);
      addLog('Failed to establish WebSocket connection', 'error');
    }
  };
  
  const startCapture = async () => {
    try {
      let url = `${BACKEND_URL}/capture/start?interface=${selectedInterface}`;
      if (bpfFilter.trim()) {
        url += `&bpf_filter=${encodeURIComponent(bpfFilter)}`;
      }
      
      const response = await fetch(url, {
        method: 'POST'
      });
      
      if (response.ok) {
        setIsCapturing(true);
        setPackets([]);
        setStats({ total_packets: 0, protocols: {}, data_transferred: 0, threats: 0 });
        addLog(`Starting capture on ${selectedInterface}`, 'success');
        
        // Make sure WebSocket is connected
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          connectWebSocket();
        }
      } else {
        const error = await response.json();
        addLog(`Failed to start capture: ${error.error}`, 'error');
        alert(`Failed to start capture: ${error.error}\n\nMake sure you run the backend as Administrator!`);
      }
    } catch (error) {
      console.error('Failed to start capture:', error);
      addLog('Cannot connect to backend', 'error');
      alert('Cannot connect to backend. Is the server running?');
    }
  };
  
  const stopCapture = async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/capture/stop`, {
        method: 'POST'
      });
      
      if (response.ok) {
        const data = await response.json();
        setIsCapturing(false);
        addLog(`Capture stopped. Total packets: ${data.final_stats?.total_packets || 0}`, 'info');
      } else {
        addLog('Failed to stop capture', 'error');
      }
    } catch (error) {
      console.error('Failed to stop capture:', error);
      addLog('Error stopping capture', 'error');
    }
  };
  
  const exportData = () => {
    const dataStr = JSON.stringify({
      stats,
      packets: packets,
      timestamp: new Date().toISOString(),
      interface: selectedInterface
    }, null, 2);
    
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `caracal-capture-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    addLog('Capture exported successfully', 'success');
  };
  
  const formatBytes = (bytes) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  };
  
  const getProtocolColor = (protocol) => {
    const colors = {
      HTTP: 'protocol-http',
      HTTPS: 'protocol-https',
      DNS: 'protocol-dns',
      TCP: 'protocol-tcp',
      UDP: 'protocol-udp',
      TLS: 'protocol-tls',
      ICMP: 'protocol-icmp',
      ARP: 'protocol-arp',
      OTHER: 'protocol-other'
    };
    return colors[protocol] || colors.OTHER;
  };
  
  // Generate hex dump for packet
  const generateHexDump = (packet) => {
    // Simulated hex dump (in real implementation, get from tshark)
    const data = `${packet.source}:${packet.destination}:${packet.protocol}`;
    let hex = '';
    let ascii = '';
    
    for (let i = 0; i < Math.min(data.length, 64); i++) {
      const code = data.charCodeAt(i);
      hex += code.toString(16).padStart(2, '0') + ' ';
      ascii += (code >= 32 && code <= 126) ? data[i] : '.';
      
      if ((i + 1) % 16 === 0) {
        hex += ' | ' + ascii + '\n';
        ascii = '';
      }
    }
    
    if (ascii) {
      hex += ' '.repeat((16 - ascii.length) * 3) + ' | ' + ascii;
    }
    
    return hex || 'No hex data available';
  };
  
  // Filter packets by protocol and search term
  const filteredPackets = packets.filter(p => {
    const matchesProtocol = filter === 'ALL' || p.protocol === filter;
    const matchesSearch = !searchTerm || 
      p.source.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.destination.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.info.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.protocol.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesProtocol && matchesSearch;
  });
  
  // Get unique protocols for filter buttons
  const availableProtocols = ['ALL', ...Object.keys(stats.protocols).filter(p => stats.protocols[p] > 0)].slice(0, 10);
  
  // Calculate protocol percentages for chart
  const protocolData = Object.entries(stats.protocols)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  
  const totalForChart = protocolData.reduce((sum, [_, count]) => sum + count, 0);
  
  return (
    <div className="app">
      {/* Header */}
      <header className="header">
        <div className="header-left">
          <div className="logo">
            <Zap size={28} />
          </div>
          <div className="title-section">
            <h1 className="title">CARACAL</h1>
            <p className="subtitle">
              Network Protocol Analyzer v0.1
              <span className={`status-badge status-${connectionStatus} ${isCapturing ? 'status-pulse' : ''}`}>
                {isCapturing ? '● CAPTURING' :
                 connectionStatus === 'connected' ? '● Connected' : 
                 connectionStatus === 'error' ? '● Backend Offline' : '● Disconnected'}
              </span>
            </p>
          </div>
        </div>
        
        <div className="header-right">
          {!isCapturing && interfaces.length > 0 && (
            <select
              value={selectedInterface}
              onChange={(e) => setSelectedInterface(e.target.value)}
              className="interface-select"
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
            className={`btn ${isCapturing ? 'btn-stop btn-pulse' : 'btn-start'}`}
          >
            {isCapturing ? <Square size={16} /> : <Play size={16} />}
            {isCapturing ? 'Stop Capture' : 'Start Capture'}
          </button>
          
          <button 
            onClick={exportData}
            disabled={packets.length === 0}
            className="btn btn-secondary"
            title="Export to JSON"
          >
            <Download size={16} />
            Export
          </button>
          
          <button 
            onClick={() => {
              checkBackendStatus();
              if (connectionStatus === 'disconnected') {
                connectWebSocket();
              }
            }}
            className="btn btn-icon"
            title="Refresh connection"
          >
            <RefreshCw size={16} />
          </button>
          
          <button 
            onClick={() => setShowCharts(!showCharts)}
            className={`btn btn-icon ${showCharts ? 'btn-active' : ''}`}
            title="Toggle charts"
          >
            <TrendingUp size={16} />
          </button>
        </div>
      </header>

      <div className="tagline">
        "Hear what others can't. See what's hidden. Strike with precision."
      </div>
      
      {/* Connection Warning */}
      {connectionStatus === 'error' && (
        <div className="alert alert-error">
          <AlertTriangle size={24} />
          <div>
            <p className="alert-title">Backend Not Connected</p>
            <p className="alert-message">
              Make sure the Python server is running as Administrator: <code>python caracal_server.py</code>
            </p>
          </div>
        </div>
      )}
      
      {/* Stats Dashboard */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-header">
            <Activity size={20} className="stat-icon stat-icon-blue" />
            <span>Total Packets</span>
          </div>
          <p className="stat-value stat-animated">{stats.total_packets?.toLocaleString() || 0}</p>
          {isCapturing && <div className="stat-live-indicator">Live</div>}
        </div>
        
        <div className="stat-card">
          <div className="stat-header">
            <Wifi size={20} className="stat-icon stat-icon-green" />
            <span>Data Transferred</span>
          </div>
          <p className="stat-value stat-animated">{formatBytes(stats.data_transferred || 0)}</p>
        </div>
        
        <div className="stat-card">
          <div className="stat-header">
            <Shield size={20} className="stat-icon stat-icon-purple" />
            <span>Active Protocols</span>
          </div>
          <p className="stat-value stat-animated">
            {Object.keys(stats.protocols || {}).filter(k => stats.protocols[k] > 0).length}
          </p>
        </div>
        
        <div className="stat-card">
          <div className="stat-header">
            <AlertTriangle size={20} className="stat-icon stat-icon-red" />
            <span>Threats Detected</span>
          </div>
          <p className="stat-value stat-value-threat stat-animated">{stats.threats || 0}</p>
        </div>
      </div>
      
      {/* Protocol Chart */}
      {showCharts && protocolData.length > 0 && (
        <div className="chart-container">
          <h3 className="chart-title">
            <TrendingUp size={18} />
            Protocol Distribution
          </h3>
          <div className="chart-bars">
            {protocolData.map(([protocol, count]) => {
              const percentage = (count / totalForChart) * 100;
              return (
                <div key={protocol} className="chart-bar-wrapper">
                  <div className="chart-bar-label">
                    <span className={`protocol-badge ${getProtocolColor(protocol)}`}>
                      {protocol}
                    </span>
                    <span className="chart-bar-count">{count.toLocaleString()}</span>
                  </div>
                  <div className="chart-bar-bg">
                    <div 
                      className={`chart-bar-fill ${getProtocolColor(protocol)}`}
                      style={{ width: `${percentage}%` }}
                    >
                      <span className="chart-bar-percentage">{percentage.toFixed(1)}%</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      
      {/* BPF Filter */}
      <div className="bpf-filter-section">
        <div className="bpf-filter-header">
          <Filter size={18} />
          <span>BPF Filter (Berkeley Packet Filter)</span>
        </div>
        <input
          type="text"
          placeholder="e.g., tcp port 80, host 192.168.1.1, not arp"
          value={bpfFilter}
          onChange={(e) => setBpfFilter(e.target.value)}
          disabled={isCapturing}
          className="bpf-filter-input"
        />
        <p className="bpf-filter-hint">
          Examples: <code>tcp</code>, <code>udp port 53</code>, <code>host 8.8.8.8</code>, <code>not icmp</code>
        </p>
      </div>
      
      {/* Protocol Filters and Search */}
      <div className="controls-section">
        <div className="filter-section">
          <span className="filter-label">Quick Filters:</span>
          <div className="filter-buttons">
            {availableProtocols.map(proto => (
              <button
                key={proto}
                onClick={() => setFilter(proto)}
                className={`filter-btn ${filter === proto ? 'filter-btn-active' : ''}`}
              >
                {proto} {proto !== 'ALL' && stats.protocols?.[proto] ? `(${stats.protocols[proto]})` : ''}
              </button>
            ))}
          </div>
        </div>
        
        <div className="search-section">
          <Search size={18} />
          <input
            type="text"
            placeholder="Search packets by IP, protocol, or info..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="search-input"
          />
          {searchTerm && (
            <button onClick={() => setSearchTerm('')} className="search-clear">
              ✕
            </button>
          )}
        </div>
      </div>
      
      {/* Packet List */}
      <div className="packet-list">
        <div className="packet-list-header">
          <h3>Live Packet Capture</h3>
          <div className="packet-list-actions">
            <p>
              Showing {filteredPackets.length} packets
              {isCapturing && <span className="live-indicator">● Live</span>}
            </p>
            <button 
              onClick={() => setShowHexViewer(!showHexViewer)}
              className={`btn-small ${showHexViewer ? 'btn-active' : ''}`}
              title="Toggle hex viewer"
            >
              <Code size={14} />
              Hex View
            </button>
          </div>
        </div>
        
        <div className="packet-table-wrapper">
          <table className="packet-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Time</th>
                <th>Source</th>
                <th>Destination</th>
                <th>Protocol</th>
                <th>Length</th>
                <th>Info</th>
              </tr>
            </thead>
            <tbody>
              {filteredPackets.length === 0 ? (
                <tr>
                  <td colSpan="7" className="empty-state">
                    {isCapturing ? (
                      <div className="loading-spinner">
                        <div className="spinner"></div>
                        <p>Capturing packets...</p>
                      </div>
                    ) : searchTerm ? 'No packets match your search' :
                     'Click "Start Capture" to begin monitoring'}
                  </td>
                </tr>
              ) : (
                filteredPackets.map((packet, idx) => (
                  <tr
                    key={packet.id}
                    onClick={() => setSelectedPacket(packet)}
                    className={`packet-row packet-row-animated ${packet.threat ? 'packet-row-threat' : ''}`}
                  >
                    <td className="packet-number">{packet.frame_number}</td>
                    <td className="packet-time">
                      {new Date(packet.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="packet-ip">{packet.source}</td>
                    <td className="packet-ip">{packet.destination}</td>
                    <td>
                      <span className={`protocol-badge ${getProtocolColor(packet.protocol)}`}>
                        {packet.protocol}
                      </span>
                    </td>
                    <td>{packet.length} B</td>
                    <td className="packet-info">
                      {packet.threat && <AlertTriangle size={14} className="threat-icon" />}
                      {packet.info}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      
      {/* Capture Log */}
      {captureLog.length > 0 && (
        <div className="capture-log">
          <div className="capture-log-header">
            <h4>Capture Log</h4>
            <button onClick={() => setCaptureLog([])} className="btn-small">Clear</button>
          </div>
          <div className="capture-log-content">
            {captureLog.map((log, idx) => (
              <div key={idx} className={`log-entry log-${log.type}`}>
                <span className="log-time">{log.time}</span>
                <span className="log-message">{log.message}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      
      {/* Packet Details Modal */}
      {selectedPacket && (
        <div className="modal-overlay" onClick={() => setSelectedPacket(null)}>
          <div className="modal modal-large" onClick={e => e.stopPropagation()}>
            <h3 className="modal-title">Packet Details - Frame #{selectedPacket.frame_number}</h3>
            <div className="modal-content">
              <div className="detail-grid">
                <div className="detail-row">
                  <span className="detail-label">Frame Number:</span>
                  <span className="detail-value">{selectedPacket.frame_number}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Timestamp:</span>
                  <span className="detail-value">{new Date(selectedPacket.timestamp).toLocaleString()}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Source:</span>
                  <span className="detail-value detail-value-mono">{selectedPacket.source}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Destination:</span>
                  <span className="detail-value detail-value-mono">{selectedPacket.destination}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Protocol:</span>
                  <span className="detail-value">
                    <span className={`protocol-badge ${getProtocolColor(selectedPacket.protocol)}`}>
                      {selectedPacket.protocol}
                    </span>
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Length:</span>
                  <span className="detail-value">{selectedPacket.length} bytes</span>
                </div>
                <div className="detail-row detail-row-full">
                  <span className="detail-label">Info:</span>
                  <span className="detail-value">{selectedPacket.info}</span>
                </div>
              </div>
              
              {showHexViewer && (
                <div className="hex-viewer">
                  <h4>Hex Dump</h4>
                  <pre className="hex-dump">{generateHexDump(selectedPacket)}</pre>
                </div>
              )}
              
              {selectedPacket.threat && (
                <div className="threat-alert">
                  <div className="threat-alert-header">
                    <AlertTriangle size={20} />
                    <span>Potential Threat Detected</span>
                  </div>
                  <p>This packet has been flagged for unusual behavior. Further analysis recommended.</p>
                </div>
              )}
            </div>
            <button onClick={() => setSelectedPacket(null)} className="modal-close-btn">
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;