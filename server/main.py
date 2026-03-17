import os
from typing import List, Dict, Any, Optional
from absl import app, flags, logging
import uvicorn
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from google import genai
from collections import deque, defaultdict

FLAGS = flags.FLAGS
flags.DEFINE_integer('port', 8000, 'Port to run the Uvicorn server on.')
flags.DEFINE_string('static_dir', './build', 'Directory of the built React frontend.')

# Initialize FastAPI
fastapi_app = FastAPI()

# Enable CORS for local development
fastapi_app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- Type Definitions ---

class Node(BaseModel):
    id: str
    type: str
    data: Dict[str, Any]

class Edge(BaseModel):
    source: str
    target: str

class GraphPayload(BaseModel):
    nodes: List[Node]
    edges: List[Edge]

# --- Graph Execution Logic ---

def process_ai_node(prompt: str) -> str:
    """Calls the Gemini API to generate content based on the input prompt."""
    try:
        client = genai.Client()

        response = client.models.generate_content(
            model='gemini-3.1-flash-lite-preview',
            contents=prompt
        )

        return response.text
    except Exception as e:
        logging.error(f"Gemini API Error: {e}")
        return f"Error: {str(e)}"

def execute_node(node: Node, input_data: List[Any] | None = None) -> Any:
    """Executes the operation for a single node, handling multiple inputs."""
    logging.info(f"Executing node: {node.id} of type: {node.type}")
    
    # Combine multiple incoming inputs into a single string (concatenation)
    combined_input = ""
    if input_data:
        # Filter out None values and join with a space or newline
        combined_input = "\n".join([str(i) for i in input_data if i is not None and i != ""])

    if node.type == "inputNode":
        return node.data.get("textValue", "")
        
    elif node.type == "stringNode":
        operation = node.data.get("operation", "uppercase")
        if operation == "uppercase":
            return combined_input.upper()
        elif operation == "lowercase":
            return combined_input.lower()
        return combined_input
        
    elif node.type == "aiNode":
        # Combine the user's base prompt with incoming data from other nodes
        prompt_base = node.data.get("prompt", "")
        final_prompt = f"{prompt_base}\n{combined_input}".strip()
        
        if not final_prompt:
            return "Error: No prompt provided to AI Node."
            
        return process_ai_node(final_prompt)
        
    elif node.type == "visNode":
        logging.info(f"Visualizing data: {combined_input}")
        return combined_input
        
    return None

def evaluate_full_graph(payload: GraphPayload) -> Dict[str, Any]:
    """Evaluates the entire node graph using Topological Sort (Kahn's Algorithm)."""
    node_map = {node.id: node for node in payload.nodes}
    
    # graph: maps source_id -> list of target_ids
    graph = defaultdict(list)
    # in_degree: maps node_id -> number of incoming edges
    in_degree = {node.id: 0 for node in payload.nodes}
    
    # 1. Build the adjacency list and calculate in-degrees
    for edge in payload.edges:
        # Only process edges where both source and target exist
        if edge.source in node_map and edge.target in node_map:
            graph[edge.source].append(edge.target)
            in_degree[edge.target] += 1
        
    # 2. Find all nodes with NO incoming edges to start our queue
    queue = deque([node_id for node_id, degree in in_degree.items() if degree == 0])
    
    results: Dict[str, Any] = {}
    # Track inputs being passed into each node: target_id -> list of outputs from parents
    node_inputs = defaultdict(list)
    
    executed_count = 0
    
    # 3. Process the queue
    while queue:
        current_id = queue.popleft()
        current_node = node_map[current_id]
        
        # Execute the node with all collected inputs from its parents
        inputs_for_node = node_inputs.get(current_id, [])
        output = execute_node(current_node, inputs_for_node)
        results[current_id] = output
        executed_count += 1
        
        # Pass this node's output to all its children
        for target_id in graph[current_id]:
            if output is not None:
                node_inputs[target_id].append(output)
                
            in_degree[target_id] -= 1
            # If a child has received all its inputs, it's ready to execute
            if in_degree[target_id] == 0:
                queue.append(target_id)
                
    # 4. Cycle Detection
    if executed_count != len(payload.nodes):
        logging.warning("Cycle detected! Not all nodes were executed.")
        raise ValueError("Cycle detected in the node graph. Please remove circular dependencies.")
        
    return results

# --- Endpoints ---

@fastapi_app.post("/api/execute_node")
async def api_execute_node(node: Node) -> Dict[str, Any]:
    """Endpoint to run an individual node."""
    logging.info(f"Received request to execute single node: {node.id}")
    result = execute_node(node)
    return {"status": "success", "result": result}

@fastapi_app.post("/api/execute_graph")
async def api_execute_graph(payload: GraphPayload) -> Dict[str, Any]:
    """Endpoint to execute the entire graph."""
    logging.info("Received request to execute entire graph.")
    try:
        results = evaluate_full_graph(payload)
        return {"status": "success", "results": results}
    except Exception as e:
        logging.error(f"Graph execution failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@fastapi_app.post("/api/upload")
async def upload_file(file: UploadFile = File(...)) -> Dict[str, str]:
    """Handles file uploads for Input Nodes."""
    logging.info(f"Received file upload: {file.filename}")
    content = await file.read()
    # Save or process the file here
    return {"filename": file.filename, "status": "uploaded"}

def main(argv: List[str]) -> None:
    """Entry point to configure Gemini and start the Uvicorn server."""
    if len(argv) > 1:
        raise app.UsageError('Too many command-line arguments.')
        
    #api_key = os.environ.get("GEMINI_API_KEY")
    #if not api_key:
    #    logging.warning("GEMINI_API_KEY environment variable is not set. AI nodes will fail.")
    #else:
    #    genai.configure(api_key=api_key)

    # Mount static files to serve the React UI
    if os.path.exists(FLAGS.static_dir):
        fastapi_app.mount("/", StaticFiles(directory=FLAGS.static_dir, html=True), name="static")
    else:
        logging.warning(f"Static directory {FLAGS.static_dir} not found. UI will not be served.")

    logging.info(f"Starting server on port {FLAGS.port}")
    uvicorn.run(fastapi_app, host="0.0.0.0", port=FLAGS.port, log_level="info")

if __name__ == '__main__':
    app.run(main)