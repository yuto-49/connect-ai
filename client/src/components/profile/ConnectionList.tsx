import type { UserSummary } from '../../types';

type ConnectionListProps = {
  connections: UserSummary[];
};

export default function ConnectionList({ connections }: ConnectionListProps) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold text-slate-800">Connections</h2>

      {connections.length === 0 ? (
        <p className="text-sm text-slate-500">No connections yet.</p>
      ) : (
        <ul className="space-y-2">
          {connections.map((connection) => (
            <li key={connection.id} className="rounded-lg border border-slate-200 p-3">
              <p className="text-sm font-medium text-slate-800">{connection.fullName}</p>
              <p className="text-xs text-slate-500">{connection.headline ?? 'ConnectAI member'}</p>
              <p className="text-xs text-slate-400">{connection.location ?? 'Location unavailable'}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
