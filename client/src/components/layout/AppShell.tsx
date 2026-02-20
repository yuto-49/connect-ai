import { PropsWithChildren, useEffect, useMemo, useState } from 'react';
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

const nodeTypeColors: Record<MapNode['type'], string> = {
  self: '#1d4ed8',
  connection: '#0f766e',
  dm: '#a16207',
  ai: '#7e22ce',
  post: '#be123c',
};

export default function AppShell({ children }: PropsWithChildren) {
  const navigate = useNavigate();
  const isMapOpen = useChatStore((state) => state.isMapOpen);
  const setMapOpen = useChatStore((state) => state.setMapOpen);
  const unreadNotifications = useChatStore((state) => state.unreadNotifications);
  const setUnreadNotifications = useChatStore((state) => state.setUnreadNotifications);

  const [nodes, setNodes] = useState<MapNode[]>([]);
  const [edges, setEdges] = useState<MapEdge[]>([]);
  const [loadingMap, setLoadingMap] = useState(false);
  const [activeTypes, setActiveTypes] = useState<Record<MapNode['type'], boolean>>({
    self: true,
    connection: true,
    dm: true,
    ai: true,
    post: true,
  });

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
        setNodes(response.data.nodes ?? []);
        setEdges(response.data.edges ?? []);
      } catch {
        if (!cancelled) {
          setNodes([]);
          setEdges([]);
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

  const nodePositions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const selfNode = visibleNodes.find((node) => node.type === 'self');

    if (selfNode) {
      map.set(selfNode.id, { x: 50, y: 50 });
    }

    const others = visibleNodes.filter((node) => node.type !== 'self');
    const radius = 36;

    others.forEach((node, index) => {
      const angle = (2 * Math.PI * index) / Math.max(1, others.length);
      map.set(node.id, {
        x: 50 + radius * Math.cos(angle),
        y: 50 + radius * Math.sin(angle),
      });
    });

    return map;
  }, [visibleNodes]);

  async function closeMap() {
    setMapOpen(false);
    try {
      await api.put('/api/navigation/map/layout', { layout: { filters: activeTypes } });
    } catch {
      // Layout persistence is best effort in v1 local mode.
    }
  }

  function navigateFromNode(node: MapNode) {
    navigate(node.route);
    setMapOpen(false);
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
                <p className="text-xs text-slate-500">Graph structure for navigating people, posts, DM, and AI threads</p>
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
              <aside className="w-64 shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-3">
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

                <div className="mt-4 border-t border-slate-200 pt-3 text-xs text-slate-500">
                  Nodes: {visibleNodes.length}
                  <br />
                  Edges: {visibleEdges.length}
                </div>
              </aside>

              <section className="relative flex-1 overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
                {loadingMap ? (
                  <div className="flex h-full items-center justify-center text-sm text-slate-300">Loading map...</div>
                ) : (
                  <>
                    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                      {visibleEdges.map((edge) => {
                        const source = nodePositions.get(edge.source);
                        const target = nodePositions.get(edge.target);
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
                      const position = nodePositions.get(node.id);
                      if (!position) return null;

                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => navigateFromNode(node)}
                          className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40 px-3 py-2 text-xs text-white shadow-lg backdrop-blur-sm hover:scale-105"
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
