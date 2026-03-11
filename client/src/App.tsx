import { useState, useCallback } from 'react';

// 1. Import runtime values (components, functions, enums)
import {
    ReactFlow,
    addEdge,
    applyNodeChanges,
    applyEdgeChanges,
    Background,
    Controls,
    Handle,
    Position,
    NodeResizer,
    useReactFlow
} from '@xyflow/react';

// 2. Import TypeScript types explicitly
import type {
    Node,
    Edge,
    NodeChange,
    EdgeChange,
    Connection
} from '@xyflow/react';

// 3. Styles
import '@xyflow/react/dist/style.css';
import './styles.css';

// --- Types ---
type NodeData = {
    label: string;
    textValue?: string; // For Input nodes
    operation?: string; // For String nodes
    prompt?: string;    // For AI nodes
    result?: string;
    onRun?: (id: string) => void;
    onEdit?: (id: string) => void;
};

// --- Custom Node Components ---

// We add 'selected' to the props to conditionally show the resizer
const BaseNodeProps = ({ id, data, children, hasInput = true, hasOutput = true, selected }: any) => (
    <>
        <NodeResizer color="#2563eb" isVisible={selected} minWidth={180} minHeight={120} />
        <div className="custom-node">
            {/* Change handles to Left and Right */}
            {hasInput && <Handle type="target" position={Position.Left} />}

            <div className="node-header">{data.label}</div>
            <div className="node-content">{children}</div>
            <div className="node-actions">
                <button onClick={() => data.onEdit?.(id)}>Edit</button>
                <button onClick={() => data.onRun?.(id)}>Run</button>
            </div>

            {hasOutput && <Handle type="source" position={Position.Right} />}
        </div>
    </>
);

const InputNode = ({ id, data, selected }: { id: string, data: NodeData, selected: boolean }) => {
    const { updateNodeData } = useReactFlow();

    return (
        <BaseNodeProps id={id} data={data} hasInput={false} selected={selected}>
            <textarea
                placeholder="Enter text..."
                className="node-textarea nodrag input-node-text"
                value={data.textValue || ''}
                onChange={(e) => updateNodeData(id, { textValue: e.target.value })}
            />
            <div className="file-input-container">
                {/* File handling requires sending FormData instead of simple JSON, 
                so we'll leave this as a visual placeholder for now. */}
                <input type="file" className="node-input file-input nodrag" />
            </div>
        </BaseNodeProps>
    );
};

const StringNode = ({ id, data, selected }: { id: string, data: NodeData, selected: boolean }) => {
    const { updateNodeData } = useReactFlow();
    return (
        <BaseNodeProps id={id} data={data} selected={selected}>
            <select
                className="node-select nodrag"
                value={data.operation || 'uppercase'}
                onChange={(e) => updateNodeData(id, { operation: e.target.value })}
            >
                <option value="uppercase">Uppercase</option>
                <option value="lowercase">Lowercase</option>
            </select>
            {/* Show result if it exists */}
            {data.result && (
                <div className="node-result nodrag">
                    <div className="result-label">Output:</div>
                    <div className="result-text">{data.result}</div>
                </div>
            )}
        </BaseNodeProps>
    );
};

const AINode = ({ id, data, selected }: { id: string, data: NodeData, selected: boolean }) => {
    const { updateNodeData } = useReactFlow();
    return (
        <BaseNodeProps id={id} data={data} selected={selected}>
            <textarea
                placeholder="Prompt context..."
                className="node-textarea nodrag"
                value={data.prompt || ''}
                onChange={(e) => updateNodeData(id, { prompt: e.target.value })}
            />
            {/* Show result if it exists */}
            {data.result && (
                <div className="node-result nodrag">
                    <div className="result-label">AI Response:</div>
                    <div className="result-text">{data.result}</div>
                </div>
            )}
        </BaseNodeProps>
    );
};

const VisNode = ({ id, data, selected }: { id: string, data: NodeData, selected: boolean }) => (
    <BaseNodeProps id={id} data={data} selected={selected}>
        {!data.result ? (
            <div className="vis-placeholder">Vis Ready</div>
        ) : (
            <div className="node-result nodrag vis-result">
                <div className="result-label">Data to Visualize:</div>
                <div className="result-text">{data.result}</div>
            </div>
        )}
    </BaseNodeProps>
);

const nodeTypes = {
    inputNode: InputNode,
    stringNode: StringNode,
    aiNode: AINode,
    visNode: VisNode,
};

// --- Main Application ---

export default function App() {
    const [nodes, setNodes] = useState<Node[]>([]);
    const [edges, setEdges] = useState<Edge[]>([]);

    const onNodesChange = useCallback(
        (changes: NodeChange[]) => setNodes((nds) => applyNodeChanges(changes, nds)),
        []
    );

    const onEdgesChange = useCallback(
        (changes: EdgeChange[]) => setEdges((eds) => applyEdgeChanges(changes, eds)),
        []
    );

    const onConnect = useCallback(
        (connection: Connection) => setEdges((eds) => addEdge(connection, eds)),
        []
    );

    const handleRunNode = async (id: string) => {
        const node = nodes.find(n => n.id === id);
        if (!node) return;
        try {
            const response = await fetch('http://localhost:8000/api/execute_node', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(node),
            });
            const result = await response.json();
            console.log('Node Execution Result:', result);
        } catch (error) {
            console.error('Error executing node:', error);
        }
    };

    const handleEditNode = (id: string) => {
        console.log('Editing node:', id);
        // Future expansion: Open a modal to edit node specific configurations
    };

    const addNode = (type: string, label: string) => {
        const newNode: Node = {
            id: `${type}-${Date.now()}`,
            type,
            position: { x: Math.random() * 250, y: Math.random() * 250 },
            data: { label, onRun: handleRunNode, onEdit: handleEditNode },
        };
        setNodes((nds) => [...nds, newNode]);
    };

    const runFullGraph = async () => {
        try {
            const response = await fetch('http://localhost:8000/api/execute_graph', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ nodes, edges }),
            });

            const payload = await response.json();

            if (payload.status === 'success') {
                console.log('Graph executed successfully!', payload.results);

                // 2. Map the results back into the node state
                setNodes((currentNodes) =>
                    currentNodes.map((node) => {
                        // If the backend returned a result for this specific node ID
                        if (payload.results[node.id] !== undefined) {
                            return {
                                ...node,
                                data: { ...node.data, result: payload.results[node.id] },
                            };
                        }
                        return node;
                    })
                );
            }
        } catch (error) {
            console.error('Error executing graph:', error);
        }
    };

    return (
        <div className="app-container">
            <div className="toolbar">
                <h2>Graph Editor</h2>
                <button onClick={() => addNode('inputNode', 'Data Input')}>+ Input Node</button>
                <button onClick={() => addNode('stringNode', 'String Op')}>+ String Node</button>
                <button onClick={() => addNode('aiNode', 'AI Prompt')}>+ AI Node</button>
                <button onClick={() => addNode('visNode', 'Visualization')}>+ Vis Node</button>
                <hr />
                <button className="run-btn" onClick={runFullGraph}>▶ Run Graph</button>
            </div>
            <div className="canvas-container">
                <ReactFlow
                    nodes={nodes}
                    edges={edges}
                    onNodesChange={onNodesChange}
                    onEdgesChange={onEdgesChange}
                    onConnect={onConnect}
                    nodeTypes={nodeTypes}
                    fitView
                >
                    <Background />
                    <Controls />
                </ReactFlow>
            </div>
        </div>
    );
}