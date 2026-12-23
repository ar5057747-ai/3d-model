import { ArrowUpRight, Download, FolderOpen, Plus, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { getModelDownloadUrl, resolveApiAssetUrl } from '../lib/api';
import type { CharacterProject, ProjectStatus } from '../shared/types';

interface ProjectsViewProps {
  projects: CharacterProject[];
  loading: boolean;
  onOpenProject: (project: CharacterProject) => void;
  onDeleteProject: (id: string) => Promise<void>;
  onNewProject: () => void;
}

const FILTERS: Array<{ id: 'all' | ProjectStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'completed', label: 'Completed' },
  { id: 'analyzed', label: 'Analyzed' },
  { id: 'failed', label: 'Failed' },
];

export function ProjectsView({
  projects,
  loading,
  onOpenProject,
  onDeleteProject,
  onNewProject,
}: ProjectsViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | ProjectStatus>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      if (filter !== 'all' && p.status !== filter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.analysis?.archetype || '').toLowerCase().includes(q)
      );
    });
  }, [projects, query, filter]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteProject(id);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <p className="text-xs text-[#8B95A5] mb-1">Workspace Library</p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Projects & History
          </h1>
        </div>
        <button
          type="button"
          onClick={onNewProject}
          className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#2b7fff] rounded-lg hover:bg-[#4790ff] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          New Character
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#111419] border border-white/[0.08] rounded-lg w-fit">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === f.id
                  ? 'bg-[#1f2631] text-white'
                  : 'text-[#8B95A5] hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter projects…"
            aria-label="Filter projects"
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#111419] border border-white/[0.08] rounded-lg text-white placeholder:text-[#667085]"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 bg-[#111419] border border-white/[0.06] rounded-lg animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-[#111419] border border-white/[0.08] rounded-xl p-12 text-center space-y-3">
          <FolderOpen className="w-8 h-8 text-[#667085] mx-auto" />
          <p className="font-display text-lg font-medium text-white">No saved projects yet</p>
          <p className="text-xs text-[#98a2b3] max-w-sm mx-auto leading-relaxed">
            Upload a character image in the Image to 3D generator to analyze references, track generation jobs, and persist models here.
          </p>
          <button
            type="button"
            onClick={onNewProject}
            className="mt-2 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#2b7fff] rounded-lg hover:bg-[#4790ff] transition-colors"
          >
            Start First Character
          </button>
        </div>
      ) : (
        <div className="bg-[#111419] border border-white/[0.08] rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] text-[11px] text-[#8B95A5] font-medium">
                <th className="px-4 py-3">Character</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Engine</th>
                <th className="px-4 py-3">References</th>
                <th className="px-4 py-3">Updated</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {filtered.map((project) => {
                const thumb = project.references[0]?.url
                  ? resolveApiAssetUrl(project.references[0].url)
                  : undefined;
                const modelDownload = project.modelUrl
                  ? getModelDownloadUrl(project.id)
                  : undefined;
                return (
                  <tr
                    key={project.id}
                    className="hover:bg-white/[0.02] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        <div className="w-10 h-12 rounded bg-[#0c1016] border border-white/[0.08] overflow-hidden shrink-0">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={project.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-top"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate max-w-[220px]">
                            {project.name}
                          </p>
                          <p className="text-[11px] text-[#8B95A5] truncate max-w-[220px]">
                            {project.analysis?.archetype || project.description || 'Draft character'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={
                          project.status === 'completed'
                            ? 'text-emerald-400'
                            : project.status === 'failed'
                              ? 'text-red-400'
                              : project.status === 'analyzed'
                                ? 'text-[#60a5fa]'
                                : 'text-[#c6d0de]'
                        }
                      >
                        {project.status.charAt(0).toUpperCase() + project.status.slice(1)}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-[#98a2b3] font-mono-data uppercase text-[11px]">
                      {project.settings.engine}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-mono-data text-[#c6d0de]">
                      {project.references.length}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-mono-data text-[#8B95A5]">
                      {new Date(project.updatedAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenProject(project)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#1a2230] border border-white/10 rounded-md hover:border-[#2b7fff]/60 transition-colors"
                        >
                          Open
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                        {modelDownload && (
                          <a
                            href={modelDownload}
                            download
                            title="Download generated model"
                            className="p-1.5 text-[#98a2b3] hover:text-white transition-colors"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(project.id)}
                          disabled={deletingId === project.id}
                          title="Delete project"
                          className="p-1.5 text-[#8B95A5] hover:text-red-400 disabled:opacity-40 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
