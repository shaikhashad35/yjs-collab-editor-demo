import asyncio
import json
import websockets
import sys

# Store connected clients
clients = set()

async def handle_client(websocket, path):
    clients.add(websocket)
    try:
        async for message in websocket:
            # Broadcast the message to all connected clients
            websockets.broadcast(clients, message)
    finally:
        clients.remove(websocket)

async def start_server(host="localhost", start_port=1234, max_attempts=10):
    port = start_port
    for attempt in range(max_attempts):
        try:
            async with websockets.serve(handle_client, host, port):
                print(f"WebSocket server started at ws://{host}:{port}")
                await asyncio.Future()  # run forever
                return
        except OSError as e:
            if e.errno == 48:  # Address already in use
                print(f"Port {port} is in use, trying {port + 1}...")
                port += 1
            else:
                raise
    raise RuntimeError(f"Could not find an available port after {max_attempts} attempts")

if __name__ == "__main__":
    host = "localhost"
    start_port = 1234
    if len(sys.argv) > 1:
        start_port = int(sys.argv[1])
    asyncio.run(start_server(host, start_port))