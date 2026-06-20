"""
CARACAL Network Protocol Analyzer - Backend Server
Real-time packet capture using tshark with WebSocket streaming
"""

import asyncio
import json
import subprocess
import time
from datetime import datetime
from typing import Dict, List, Optional
import re
import signal
import sys

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import uvicorn


app = FastAPI(title="CARACAL Backend", version="0.1.0")

# CORS middleware for frontend connection
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class PacketCapture:
    """Handles tshark packet capture and processing"""
    
    def __init__(self, interface: str = None, bpf_filter: str = None):
        self.interface = interface or self._get_default_interface()
        self.bpf_filter = bpf_filter
        self.process: Optional[subprocess.Popen] = None
        self.is_capturing = False
        self.packet_count = 0
        self.stats = {
            "total_packets": 0,
            "protocols": {},
            "data_transferred": 0,
            "threats": 0
        }
    
    def _get_default_interface(self) -> str:
        """Get default network interface"""
        try:
            result = subprocess.run(
                ["tshark", "-D"],
                capture_output=True,
                text=True,
                timeout=5
            )
            lines = result.stdout.strip().split('\n')
            if lines:
                # Try to find WiFi or Ethernet interface
                for line in lines:
                    if 'Wi-Fi' in line or 'WiFi' in line or 'Wireless' in line:
                        match = re.match(r'\d+\.\s+(\S+)', line)
                        if match:
                            return match.group(1)
                
                # Fallback to first interface
                match = re.match(r'\d+\.\s+(\S+)', lines[0])
                if match:
                    return match.group(1)
            return "1"  # Fallback to interface number 1
        except Exception as e:
            print(f"Error getting interface: {e}")
            return "1"
    
    def start_capture(self):
        """Start tshark capture process"""
        if self.is_capturing:
            return
        
        try:
            # Simplified tshark command for better compatibility
            cmd = [
                "tshark",
                "-i", self.interface,
                "-l",  # Line buffered
                "-T", "fields",  # Field output (easier to parse)
                "-e", "frame.number",
                "-e", "frame.time_relative",
                "-e", "frame.len",
                "-e", "ip.src",
                "-e", "ip.dst",
                "-e", "ipv6.src", 
                "-e", "ipv6.dst",
                "-e", "_ws.col.Protocol",
                "-e", "_ws.col.Info",
                "-E", "separator=|",
                "-E", "occurrence=f"
            ]
            
            # Add BPF filter if provided
            if self.bpf_filter:
                cmd.extend(["-f", self.bpf_filter])
            
            print(f"Starting capture with command: {' '.join(cmd)}")
            
            self.process = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                bufsize=1,
                universal_newlines=True
            )
            self.is_capturing = True
            self.packet_count = 0
            print(f"✓ Started capturing on interface: {self.interface}")
            
        except FileNotFoundError:
            raise Exception("tshark not found! Please install Wireshark/tshark first.")
        except Exception as e:
            raise Exception(f"Failed to start capture: {str(e)}")
    
    def stop_capture(self):
        """Stop tshark capture process"""
        if self.process:
            try:
                self.process.terminate()
                self.process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
            except Exception as e:
                print(f"Error stopping capture: {e}")
            finally:
                self.is_capturing = False
                self.process = None
                print("✓ Stopped packet capture")
    
    def parse_packet_line(self, line: str) -> Optional[Dict]:
        """Parse tshark field output line"""
        try:
            parts = line.strip().split('|')
            if len(parts) < 9:
                return None
            
            frame_num = parts[0] or "0"
            timestamp = parts[1] or "0.0"
            length = int(parts[2]) if parts[2] else 0
            
            # Get source and destination (IPv4 or IPv6)
            source = parts[3] or parts[5] or "Unknown"
            destination = parts[4] or parts[6] or "Unknown"
            
            protocol = parts[7] or "UNKNOWN"
            info = parts[8] or "No info"
            
            # Clean up protocol name
            protocol = protocol.upper().strip()
            
            # Simple threat detection
            threat = self._detect_threat(protocol, destination, length)
            
            # Update stats
            self.packet_count += 1
            self.stats["total_packets"] += 1
            self.stats["protocols"][protocol] = self.stats["protocols"].get(protocol, 0) + 1
            self.stats["data_transferred"] += length
            if threat:
                self.stats["threats"] += 1
            
            packet = {
                "id": f"{frame_num}_{time.time()}",
                "frame_number": frame_num,
                "timestamp": datetime.now().isoformat(),
                "source": source,
                "destination": destination,
                "protocol": protocol,
                "length": length,
                "info": info[:100],  # Limit info length
                "threat": threat,
                "raw_protocols": protocol
            }
            
            return packet
            
        except Exception as e:
            print(f"Error parsing packet: {e} - Line: {line}")
            return None
    
    def _detect_threat(self, protocol: str, destination: str, length: int) -> bool:
        """Simple threat detection logic"""
        # Flag known malicious patterns
        suspicious_keywords = ['malware', 'trojan', 'backdoor', 'exploit']
        
        # Check for suspicious patterns in destination
        if any(keyword in destination.lower() for keyword in suspicious_keywords):
            return True
        
        # Flag very large packets (potential data exfiltration)
        if length > 9000:
            return True
        
        return False
    
    async def stream_packets(self, websocket: WebSocket):
        """Stream packets to WebSocket client"""
        print("Starting packet stream...")
        
        while self.is_capturing and self.process:
            try:
                # Read line from tshark
                if self.process.stdout:
                    line = self.process.stdout.readline()
                    
                    if not line:
                        # Check if process is still running
                        if self.process.poll() is not None:
                            print("tshark process ended")
                            break
                        await asyncio.sleep(0.01)
                        continue
                    
                    # Parse packet
                    packet = self.parse_packet_line(line)
                    
                    if packet:
                        # Send packet to frontend
                        await websocket.send_json({
                            "type": "packet",
                            "data": packet
                        })
                        
                        # Send stats update every 10 packets
                        if self.packet_count % 10 == 0:
                            await websocket.send_json({
                                "type": "stats",
                                "data": self.stats
                            })
                
                await asyncio.sleep(0.001)  # Small delay
                
            except Exception as e:
                print(f"Stream error: {e}")
                break
        
        print("Packet stream ended")


# Global capture instance
capture: Optional[PacketCapture] = None
active_websockets: List[WebSocket] = []


@app.on_event("shutdown")
async def shutdown_event():
    """Clean up on shutdown"""
    global capture
    if capture:
        capture.stop_capture()


@app.get("/")
async def root():
    """Health check endpoint"""
    return {
        "service": "CARACAL Backend",
        "version": "0.1.0",
        "status": "running",
        "capturing": capture.is_capturing if capture else False,
        "packets_captured": capture.packet_count if capture else 0
    }


@app.get("/interfaces")
async def list_interfaces():
    """List available network interfaces with live stats"""
    try:
        result = subprocess.run(
            ["tshark", "-D"],
            capture_output=True,
            text=True,
            timeout=5
        )
        interfaces = []
        for line in result.stdout.strip().split('\n'):
            match = re.match(r'(\d+)\.\s+(\S+)\s*(.*)?', line)
            if match:
                iface_id = match.group(1)
                iface_name = match.group(2)
                iface_desc = match.group(3).strip() if match.group(3) else ""
                
                # Try to get interface stats (packet count)
                stats = get_interface_stats(iface_id)
                
                interfaces.append({
                    "id": iface_id,
                    "name": iface_name,
                    "description": iface_desc,
                    "packets": stats.get("packets", 0),
                    "active": stats.get("active", False)
                })
        
        return {"interfaces": interfaces}
    except Exception as e:
        return JSONResponse(
            status_code=500,
            content={"error": str(e)}
        )


def get_interface_stats(interface_id: str) -> Dict:
    """Get live statistics for an interface"""
    try:
        # Run a quick 2-second capture to see if interface has traffic
        result = subprocess.run(
            ["tshark", "-i", interface_id, "-a", "duration:2", "-q"],
            capture_output=True,
            text=True,
            timeout=3
        )
        
        # Parse output for packet count
        output = result.stderr  # tshark outputs stats to stderr
        packet_match = re.search(r'(\d+)\s+packets?\s+captured', output)
        
        if packet_match:
            packets = int(packet_match.group(1))
            return {
                "packets": packets,
                "active": packets > 0
            }
        
        return {"packets": 0, "active": False}
        
    except Exception as e:
        print(f"Error getting stats for interface {interface_id}: {e}")
        return {"packets": 0, "active": False}


@app.post("/capture/start")
async def start_capture(interface: str = None, bpf_filter: str = None):
    """Start packet capture"""
    global capture
    try:
        # Stop existing capture if any
        if capture and capture.is_capturing:
            capture.stop_capture()
        
        # Create new capture instance
        capture = PacketCapture(interface, bpf_filter)
        capture.start_capture()
        
        # Notify all connected WebSockets
        for ws in active_websockets:
            try:
                await ws.send_json({
                    "type": "capture_started",
                    "interface": capture.interface
                })
            except:
                pass
        
        return {
            "status": "started",
            "interface": capture.interface,
            "bpf_filter": bpf_filter
        }
    except Exception as e:
        return JSONResponse(
            status_code=500,
            content={"error": str(e)}
        )


@app.post("/capture/stop")
async def stop_capture():
    """Stop packet capture"""
    global capture
    if capture:
        stats = capture.stats.copy()
        capture.stop_capture()
        
        # Notify all connected WebSockets
        for ws in active_websockets:
            try:
                await ws.send_json({
                    "type": "capture_stopped",
                    "final_stats": stats
                })
            except:
                pass
        
        return {
            "status": "stopped",
            "final_stats": stats
        }
    return {"status": "not_capturing"}


@app.get("/stats")
async def get_stats():
    """Get current capture statistics"""
    if capture:
        return {
            **capture.stats,
            "is_capturing": capture.is_capturing,
            "interface": capture.interface
        }
    return {
        "total_packets": 0,
        "protocols": {},
        "data_transferred": 0,
        "threats": 0,
        "is_capturing": False
    }


@app.websocket("/ws/packets")
async def websocket_packets(websocket: WebSocket):
    """WebSocket endpoint for real-time packet streaming"""
    global capture, active_websockets
    
    await websocket.accept()
    active_websockets.append(websocket)
    print(f"✓ WebSocket client connected (Total: {len(active_websockets)})")
    
    try:
        # Send initial connection message
        await websocket.send_json({
            "type": "connected",
            "message": "Connected to CARACAL",
            "capturing": capture.is_capturing if capture else False
        })
        
        # If capture is already running, start streaming
        if capture and capture.is_capturing:
            await capture.stream_packets(websocket)
        else:
            # Keep connection alive and wait for messages
            while True:
                try:
                    # Wait for messages from frontend
                    data = await asyncio.wait_for(websocket.receive_json(), timeout=1.0)
                    
                    if data.get("command") == "start":
                        if capture and capture.is_capturing:
                            await capture.stream_packets(websocket)
                            break
                    elif data.get("command") == "ping":
                        await websocket.send_json({"type": "pong"})
                        
                except asyncio.TimeoutError:
                    # Check if capture started
                    if capture and capture.is_capturing:
                        await capture.stream_packets(websocket)
                        break
                    # Send keepalive
                    await websocket.send_json({"type": "keepalive"})
                except WebSocketDisconnect:
                    break
                    
    except WebSocketDisconnect:
        print("✓ WebSocket client disconnected")
    except Exception as e:
        print(f"WebSocket error: {e}")
    finally:
        if websocket in active_websockets:
            active_websockets.remove(websocket)
        print(f"WebSocket closed (Remaining: {len(active_websockets)})")


def signal_handler(sig, frame):
    """Handle Ctrl+C gracefully"""
    print("\n\n✓ Shutting down CARACAL...")
    global capture
    if capture:
        capture.stop_capture()
    sys.exit(0)


if __name__ == "__main__":
    # Register signal handler for graceful shutdown
    signal.signal(signal.SIGINT, signal_handler)
    
    print("""
    ╔═══════════════════════════════════════════╗
    ║   CARACAL Network Protocol Analyzer       ║
    ║   Backend Server v0.1.0                   ║
    ║   "Strike with precision"                 ║
    ╚═══════════════════════════════════════════╝
    """)
    
    # Check if tshark is available
    try:
        result = subprocess.run(["tshark", "-v"], capture_output=True, check=True)
        print("✓ tshark found and ready")
        
        # Show version
        version_line = result.stdout.decode().split('\n')[0]
        print(f"  {version_line}")
    except FileNotFoundError:
        print("✗ ERROR: tshark not found!")
        print("  Please install Wireshark/tshark first")
        print("  Download from: https://www.wireshark.org/download.html")
        sys.exit(1)
    except Exception as e:
        print(f"✗ ERROR: {e}")
        sys.exit(1)
    
    print("\n⚠️  IMPORTANT: Run this script as Administrator for packet capture!")
    print("\nStarting server on http://localhost:8000")
    print("WebSocket endpoint: ws://localhost:8000/ws/packets\n")
    
    try:
        uvicorn.run(app, host="0.0.0.0", port=8000, log_level="info")
    except KeyboardInterrupt:
        print("\n✓ Server stopped")
        if capture:
            capture.stop_capture()