import { StrictMode, lazy, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'sonner';
import './index.css';
import { useSession, useRuntime } from '@/lib/hooks';
import { supabaseConfigured } from '@/lib/supabase';
import { pairRuntime, runtimeConfig } from '@/lib/runtime';
import { AppShell, useTheme } from '@/components/layout/AppShell';
import { Spinner } from '@/components/ui';
import AuthPage from '@/pages/Auth';

const Dashboard = lazy(() => import('@/pages/Dashboard'));
const CommandCenter = lazy(() => import('@/pages/CommandCenter'));
const AgentStudio = lazy(() => import('@/pages/AgentStudio'));
const AgentActivity = lazy(() => import('@/pages/AgentActivity'));
const Conversations = lazy(() => import('@/pages/Conversations'));
const Workflows = lazy(() => import('@/pages/Workflows'));
const WorkflowEditor = lazy(() => import('@/pages/WorkflowEditor'));
const Schedules = lazy(() => import('@/pages/Schedules'));
const Executions = lazy(() => import('@/pages/Executions'));
const McpHub = lazy(() => import('@/pages/McpHub'));
const ConnectedTools = lazy(() => import('@/pages/ConnectedTools'));
const ServerManagement = lazy(() => import('@/pages/ServerManagement'));
const Projects = lazy(() => import('@/pages/Projects'));
const FileManager = lazy(() => import('@/pages/FileManager'));
const Terminal = lazy(() => import('@/pages/Terminal'));
const ActivityCenter = lazy(() => import('@/pages/ActivityCenter'));
const Permissions = lazy(() => import('@/pages/Permissions'));
const SettingsPage = lazy(() => import('@/pages/Settings'));

function AutoPair() {
  const rt = useRuntime();
  useEffect(() => {
    // Pair automatically once the runtime is reachable and the user has entered its token.
    if (rt.online && !rt.paired && runtimeConfig.token) void pairRuntime().catch(() => {});
  }, [rt.online, rt.paired]);
  return null;
}

function App() {
  useTheme();
  const { session, loading } = useSession();
  if (!supabaseConfigured) {
    return <div className="grid h-full place-items-center p-6 text-center text-sm text-muted">Supabase is not configured. Copy <code>frontend/.env.example</code> to <code>frontend/.env.local</code> and fill in the publishable key.</div>;
  }
  if (loading) return <div className="grid h-full place-items-center"><Spinner /></div>;
  if (!session) return <AuthPage />;
  return (
    <>
      <AutoPair />
      <Suspense fallback={<div className="grid h-full place-items-center"><Spinner /></div>}>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<Dashboard />} />
            <Route path="command" element={<CommandCenter />} />
            <Route path="command/:id" element={<CommandCenter />} />
            <Route path="agents" element={<AgentStudio />} />
            <Route path="activity/agents" element={<AgentActivity />} />
            <Route path="tasks" element={<AgentActivity />} />
            <Route path="conversations" element={<Conversations />} />
            <Route path="workflows" element={<Workflows />} />
            <Route path="workflows/:id" element={<WorkflowEditor />} />
            <Route path="schedules" element={<Schedules />} />
            <Route path="executions" element={<Executions />} />
            <Route path="mcp" element={<McpHub />} />
            <Route path="tools" element={<ConnectedTools />} />
            <Route path="servers" element={<ServerManagement />} />
            <Route path="projects" element={<Projects />} />
            <Route path="files" element={<FileManager />} />
            <Route path="terminal" element={<Terminal />} />
            <Route path="activity" element={<ActivityCenter />} />
            <Route path="permissions" element={<Permissions />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <App />
      <Toaster theme="system" position="bottom-right" toastOptions={{ className: '!bg-elev !border-border !text-fg' }} />
    </BrowserRouter>
  </StrictMode>,
);
