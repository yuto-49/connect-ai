import {
  FormEvent,
  type PointerEvent as ReactPointerEvent,
  PropsWithChildren,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api/axios';
import { useChatStore } from '../../store/chatStore';
import type { MapEdge, MapNode } from '../../types';
import Navbar from './Navbar';

type MapApiResponse = {
  nodes: MapNode[];
  edges: MapEdge[];
  layout: unknown;
};

type NodePosition = {
  x: number;
  y: number;
};

type SavedLayout = {
  filters?: Partial<Record<MapNode['type'], boolean>>;
  nodes?: Array<{ id: string; x: number; y: number }>;
  customNodes?: MapNode[];
};

const defaultActiveTypes: Record<MapNode['type'], boolean> = {
  self: true,
  connection: true,
  dm: true,
  ai: true,
  post: true,
  custom: true,
  plan: true,
};

const nodeTypeColors: Record<MapNode['type'], string> = {
  self: '#1d4ed8',
  connection: '#0f766e',
  dm: '#a16207',
  ai: '#7e22ce',
  post: '#be123c',
  custom: '#475569',
  plan: '#0ea5e9',
};

function clampToCanvas(value: number): number {
  return Math.min(96, Math.max(4, value));
}

function normalizeRoute(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '/';
  if (/^https?:\/\//.test(trimmed)) return trimmed;
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function parseSavedLayout(input: unknown): SavedLayout {
  if (!input || typeof input !== 'object') return {};

  const candidate = input as {
    filters?: unknown;
    nodes?: unknown;
    customNodes?: unknown;
  };

  const parsed: SavedLayout = {};

  if (candidate.filters && typeof candidate.filters === 'object') {
    parsed.filters = {};
    for (const key of Object.keys(defaultActiveTypes) as Array<MapNode['type']>) {
      const value = (candidate.filters as Record<string, unknown>)[key];
      if (typeof value === 'boolean') {
        parsed.filters[key] = value;
      }
    }
  }

  if (Array.isArray(candidate.nodes)) {
    parsed.nodes = candidate.nodes
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const id = (item as { id?: unknown }).id;
        const x = (item as { x?: unknown }).x;
        const y = (item as { y?: unknown }).y;

        if (typeof id !== 'string' || typeof x !== 'number' || typeof y !== 'number') {
          return null;
        }

        return {
          id,
          x: clampToCanvas(x),
          y: clampToCanvas(y),
        };
      })
      .filter(Boolean) as Array<{ id: string; x: number; y: number }>;
  }

  if (Array.isArray(candidate.customNodes)) {
    parsed.customNodes = candidate.customNodes
      .map((item) => {
        if (!item || typeof item !== 'object') return null;

        const id = (item as { id?: unknown }).id;
        const label = (item as { label?: unknown }).label;
        const route = (item as { route?: unknown }).route;
        const type = (item as { type?: unknown }).type;

        if (typeof id !== 'string' || typeof label !== 'string' || typeof route !== 'string') {
          return null;
        }

        if (type && type !== 'custom') {
          return null;
        }

        return {
          id,
          type: 'custom' as const,
          label,
          route: normalizeRoute(route),
        };
      })
      .filter(Boolean) as MapNode[];
  }

  return parsed;
}

function buildDefaultPositions(nodes: MapNode[], initial: Record<string, NodePosition>): Record<string, NodePosition> {
  const positions = { ...initial };

  const selfNode = nodes.find((node) => node.type === 'self');
  if (selfNode && !positions[selfNode.id]) {
    positions[selfNode.id] = { x: 50, y: 50 };
  }

  const missing = nodes.filter((node) => !positions[node.id]);
  const radius = 36;

  missing.forEach((node, index) => {
    const angle = (2 * Math.PI * index) / Math.max(1, missing.length);
    positions[node.id] = {
      x: clampToCanvas(50 + radius * Math.cos(angle)),
      y: clampToCanvas(50 + radius * Math.sin(angle)),
    };
  });

  return positions;
}

function buildCustomEdges(nodes: MapNode[]): MapEdge[] {
  const selfNode = nodes.find((node) => node.type === 'self');
  if (!selfNode) return [];

  return nodes
    .filter((node) => node.type === 'custom')
    .map((node) => ({
      id: `edge:${selfNode.id}->${node.id}`,
      source: selfNode.id,
      target: node.id,
      relation: 'custom_link',
    }));
}

export default function AppShell({ children }: PropsWithChildren) {
  const navigate = useNavigate();
  const isMapOpen = useChatStore((state) => state.isMapOpen);
  const setMapOpen = useChatStore((state) => state.setMapOpen);
  const unreadNotifications = useChatStore((state) => state.unreadNotifications);
  const setUnreadNotifications = useChatStore((state) => state.setUnreadNotifications);

  const [nodes, setNodes] = useState<MapNode[]>([]);
  const [edges, setEdges] = useState<MapEdge[]>([]);
  const [nodePositions, setNodePositions] = useState<Record<string, NodePosition>>({});
  const [loadingMap, setLoadingMap] = useState(false);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [activeTypes, setActiveTypes] = useState<Record<MapNode['type'], boolean>>(defaultActiveTypes);

  const [newNodeLabel, setNewNodeLabel] = useState('');
  const [newNodeRoute, setNewNodeRoute] = useState('/');

  const mapCanvasRef = useRef<HTMLDivElement | null>(null);
  const dragMovedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    async function loadUnreadCount() {
      try {
        const response = await api.get('/api/notifications', { params: { limit: 1, unreadOnly: true } });
        if (!cancelled) {
          setUnreadNotifications(response.data.unreadCount ?? 0);
        }
      } catch {
        if (!cancelled) {
          setUnreadNotifications(0);
        }
      }
    }

    void loadUnreadCount();
    const interval = setInterval(loadUnreadCount, 20000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [setUnreadNotifications]);

  useEffect(() => {
    if (!isMapOpen) return;

    let cancelled = false;

    async function loadMap() {
      setLoadingMap(true);
      try {
        const response = await api.get<MapApiResponse>('/api/navigation/map');
        if (cancelled) return;

        const layout = parseSavedLayout(response.data.layout);
        const customNodes = layout.customNodes ?? [];

        const mergedNodes = [...(response.data.nodes ?? []), ...customNodes];
        const mergedEdges = [...(response.data.edges ?? []), ...buildCustomEdges(mergedNodes)];

        const savedPositions = Object.fromEntries(
          (layout.nodes ?? []).map((item) => [
            item.id,
            {
              x: item.x,
              y: item.y,
            },
          ]),
        ) as Record<string, NodePosition>;

        setNodes(mergedNodes);
        setEdges(mergedEdges);
        setNodePositions(buildDefaultPositions(mergedNodes, savedPositions));

        setActiveTypes({
          ...defaultActiveTypes,
          ...(layout.filters ?? {}),
        });
      } catch {
        if (!cancelled) {
          setNodes([]);
          setEdges([]);
          setNodePositions({});
        }
      } finally {
        if (!cancelled) {
          setLoadingMap(false);
        }
      }
    }

    void loadMap();

    return () => {
      cancelled = true;
    };
  }, [isMapOpen]);

  const visibleNodes = useMemo(
    () => nodes.filter((node) => activeTypes[node.type]),
    [activeTypes, nodes],
  );

  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);

  const visibleEdges = useMemo(
    () => edges.filter((edge) => visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target)),
    [edges, visibleNodeIds],
  );

  async function closeMap() {
    setMapOpen(false);

    try {
      const customNodes = nodes.filter((node) => node.type === 'custom');
      const layoutNodes = Object.entries(nodePositions).map(([id, position]) => ({
        id,
        x: position.x,
        y: position.y,
      }));

      await api.put('/api/navigation/map/layout', {
        layout: {
          filters: activeTypes,
          nodes: layoutNodes,
          customNodes,
        },
      });
    } catch {
      // Layout persistence is best effort in v1 local mode.
    }
  }

  function navigateFromNode(node: MapNode) {
    if (/^https?:\/\//.test(node.route)) {
      window.open(node.route, '_blank', 'noopener,noreferrer');
    } else {
      navigate(node.route);
    }
    setMapOpen(false);
  }

  function updateDraggedNodePosition(clientX: number, clientY: number) {
    if (!draggingNodeId || !mapCanvasRef.current) return;

    const rect = mapCanvasRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const x = clampToCanvas(((clientX - rect.left) / rect.width) * 100);
    const y = clampToCanvas(((clientY - rect.top) / rect.height) * 100);

    setNodePositions((previous) => ({
      ...previous,
      [draggingNodeId]: { x, y },
    }));
  }

  function handleMapPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!draggingNodeId) return;

    dragMovedRef.current = true;
    updateDraggedNodePosition(event.clientX, event.clientY);
  }

  function handleMapPointerUp() {
    setDraggingNodeId(null);
  }

  function handleNodePointerDown(nodeId: string, event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();

    dragMovedRef.current = false;
    setDraggingNodeId(nodeId);
    updateDraggedNodePosition(event.clientX, event.clientY);
  }

  function handleNodeClick(node: MapNode) {
    if (dragMovedRef.current) {
      dragMovedRef.current = false;
      return;
    }

    navigateFromNode(node);
  }

  function addCustomNode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const label = newNodeLabel.trim();
    if (!label) return;

    const id = `custom:${Date.now()}`;
    const route = normalizeRoute(newNodeRoute);

    const customNode: MapNode = {
      id,
      type: 'custom',
      label,
      route,
    };

    setNodes((previous) => {
      const nextNodes = [...previous, customNode];
      setEdges((prevEdges) => [...prevEdges, ...buildCustomEdges(nextNodes).filter((edge) => !prevEdges.some((e) => e.id === edge.id))]);
      return nextNodes;
    });

    const offsetX = Math.round((Math.random() * 18 - 9) * 10) / 10;
    const offsetY = Math.round((Math.random() * 18 - 9) * 10) / 10;

    setNodePositions((previous) => ({
      ...previous,
      [id]: {
        x: clampToCanvas(50 + offsetX),
        y: clampToCanvas(50 + offsetY),
      },
    }));

    setActiveTypes((previous) => ({ ...previous, custom: true }));
    setNewNodeLabel('');
    setNewNodeRoute('/');
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar unreadCount={unreadNotifications} onOpenMap={() => setMapOpen(true)} />
      <main className="mx-auto w-full max-w-7xl px-4 py-4">{children}</main>

      {isMapOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 p-4">
          <div className="mx-auto flex h-full w-full max-w-6xl flex-col rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Node Map Navigation</h2>
                <p className="text-xs text-slate-500">
                  Drag node points to rearrange your map, or add a new custom node.
                </p>
              </div>
              <button
                type="button"
                onClick={closeMap}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <div className="flex flex-1 gap-4 overflow-hidden p-4">
              <aside className="w-72 shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <h3 className="mb-3 text-sm font-semibold text-slate-700">Filters</h3>
                <div className="space-y-2 text-sm">
                  {(Object.keys(activeTypes) as Array<MapNode['type']>).map((type) => (
                    <label key={type} className="flex items-center gap-2 text-slate-700">
                      <input
                        type="checkbox"
                        checked={activeTypes[type]}
                        onChange={(event) =>
                          setActiveTypes((previous) => ({
                            ...previous,
                            [type]: event.target.checked,
                          }))
                        }
                      />
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: nodeTypeColors[type] }}
                      />
                      {type}
                    </label>
                  ))}
                </div>

                <form onSubmit={addCustomNode} className="mt-4 border-t border-slate-200 pt-3">
                  <h4 className="text-sm font-semibold text-slate-700">Add New Node</h4>

                  <label className="mt-2 block text-xs text-slate-600" htmlFor="custom-node-label">
                    Node Label
                  </label>
                  <input
                    id="custom-node-label"
                    value={newNodeLabel}
                    onChange={(event) => setNewNodeLabel(event.target.value)}
                    placeholder="Example: Portfolio"
                    className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                  />

                  <label className="mt-2 block text-xs text-slate-600" htmlFor="custom-node-route">
                    Route or URL
                  </label>
                  <input
                    id="custom-node-route"
                    value={newNodeRoute}
                    onChange={(event) => setNewNodeRoute(event.target.value)}
                    placeholder="/profile or https://..."
                    className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                  />

                  <button
                    type="submit"
                    disabled={!newNodeLabel.trim()}
                    className="mt-3 w-full rounded-md bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
                  >
                    Create Node
                  </button>
                </form>

                <div className="mt-4 border-t border-slate-200 pt-3 text-xs text-slate-500">
                  Nodes: {visibleNodes.length}
                  <br />
                  Edges: {visibleEdges.length}
                </div>
              </aside>

              <section
                className="relative flex-1 overflow-hidden rounded-lg border border-slate-200 bg-slate-900"
                ref={mapCanvasRef}
                onPointerMove={handleMapPointerMove}
                onPointerUp={handleMapPointerUp}
                onPointerLeave={handleMapPointerUp}
              >
                {loadingMap ? (
                  <div className="flex h-full items-center justify-center text-sm text-slate-300">Loading map...</div>
                ) : (
                  <>
                    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                      {visibleEdges.map((edge) => {
                        const source = nodePositions[edge.source];
                        const target = nodePositions[edge.target];
                        if (!source || !target) return null;

                        return (
                          <line
                            key={edge.id}
                            x1={source.x}
                            y1={source.y}
                            x2={target.x}
                            y2={target.y}
                            stroke="rgba(148,163,184,0.55)"
                            strokeWidth="0.3"
                          />
                        );
                      })}
                    </svg>

                    {visibleNodes.map((node) => {
                      const position = nodePositions[node.id];
                      if (!position) return null;

                      const isDragging = draggingNodeId === node.id;

                      return (
                        <button
                          key={node.id}
                          type="button"
                          onPointerDown={(event) => handleNodePointerDown(node.id, event)}
                          onPointerUp={handleMapPointerUp}
                          onClick={() => handleNodeClick(node)}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40 px-3 py-2 text-xs text-white shadow-lg backdrop-blur-sm ${
                            isDragging ? 'cursor-grabbing ring-2 ring-white/80' : 'cursor-grab hover:scale-105'
                          }`}
                          style={{
                            left: `${position.x}%`,
                            top: `${position.y}%`,
                            backgroundColor: `${nodeTypeColors[node.type]}CC`,
                          }}
                          title={node.route}
                        >
                          {node.label}
                        </button>
                      );
                    })}
                  </>
                )}
              </section>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
