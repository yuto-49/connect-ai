type PlanRevisionPromptProps = {
  revisionMode: boolean;
};

export default function PlanRevisionPrompt({ revisionMode }: PlanRevisionPromptProps) {
  if (!revisionMode) {
    return <p className="mt-2 text-xs text-slate-500">Enter to send · Shift+Enter for line break.</p>;
  }

  return (
    <p className="mt-2 text-xs text-emerald-700">
      Revision mode active: ask to adjust scope, timeline, resources, or priorities.
    </p>
  );
}
