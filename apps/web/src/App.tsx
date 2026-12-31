import { Route, Routes, useLocation } from 'react-router';
import { AuthGate, OpenHome } from './components/AuthGate';
import { ChecklistPage } from './routes/ChecklistPage';
import { ConnectPage } from './routes/ConnectPage';
import { CreateWorkspacePage } from './routes/CreateWorkspacePage';
import { InboxPage } from './routes/InboxPage';
import { TriagePage } from './routes/TriagePage';
import { InitiativeDetailPage } from './routes/InitiativeDetailPage';
import { InitiativeListPage } from './routes/InitiativeListPage';
import { IssueDetailPage } from './routes/IssueDetailPage';
import { IssueListPage } from './routes/IssueListPage';
import {
  ProjectActivityTab,
  ProjectDetailPage,
  ProjectIssuesTab,
  ProjectOverviewTab,
} from './routes/ProjectDetailPage';
import { MyIssuesPage } from './routes/MyIssuesPage';
import { NextActionsPage } from './routes/NextActionsPage';
import { ProjectListPage } from './routes/ProjectListPage';
import { TeamListPage } from './routes/TeamListPage';
import { TeamSettingsPage } from './routes/TeamSettingsPage';
import { TrashPage } from './routes/TrashPage';
import { InvitePage } from './routes/InvitePage';
import { JoinPage } from './routes/JoinPage';
import { LabelSettingsPage } from './routes/LabelSettingsPage';
import { SettingsPage } from './routes/SettingsPage';
import { UpcomingListPage, UpcomingMonthPage } from './routes/UpcomingPage';
import { WeekBoardPage } from './routes/WeekBoardPage';
import { Layout } from './routes/Layout';
import { TabsProvider } from './lib/tabs';
import { workspaceSlug } from './lib/workspace';

export function App() {
  const { pathname } = useLocation();
  if (workspaceSlug === null) {
    // Outside the gate: someone opening an invite has no account to sign in with.
    if (pathname === '/join') return <JoinPage />;
    return (
      <AuthGate>
        <Routes>
          {/* OAuth consent for MCP connectors (server's /oauth/authorize redirects here). */}
          <Route path="connect" element={<ConnectPage />} />
          {/* For someone who is in no workspace yet. */}
          <Route path="new-workspace" element={<CreateWorkspacePage />} />
          <Route path="*" element={<OpenHome />} />
        </Routes>
      </AuthGate>
    );
  }
  // Outside the tabs: neither is a page to keep open.
  if (pathname === '/new-workspace' || pathname === '/invite') {
    return <AuthGate>{pathname === '/invite' ? <InvitePage /> : <CreateWorkspacePage />}</AuthGate>;
  }
  return (
    <AuthGate>
      <TabsProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<IssueListPage />} />
            <Route path="inbox/:ref?" element={<InboxPage />} />
            <Route path="my-issues/:view?" element={<MyIssuesPage />} />
            <Route path="triage/:ref?" element={<TriagePage />} />
            <Route path="team/:teamKey/triage/:ref?" element={<TriagePage />} />
            <Route path="week" element={<WeekBoardPage />} />
            <Route path="upcoming" element={<UpcomingListPage />} />
            <Route path="upcoming/week" element={<WeekBoardPage upcoming />} />
            <Route path="upcoming/month" element={<UpcomingMonthPage />} />
            <Route path="checklist" element={<ChecklistPage />} />
            <Route path="teams" element={<TeamListPage />} />
            <Route path="team/:teamKey" element={<IssueListPage />} />
            <Route path="team/:teamKey/week" element={<WeekBoardPage />} />
            <Route path="team/:teamKey/settings" element={<TeamSettingsPage />} />
            <Route path="issue/:ref" element={<IssueDetailPage />} />
            <Route path="initiatives" element={<InitiativeListPage />} />
            <Route path="initiative/:id" element={<InitiativeDetailPage />} />
            <Route path="projects" element={<ProjectListPage />} />
            <Route path="projects/next" element={<NextActionsPage />} />
            <Route path="project/:id" element={<ProjectDetailPage />}>
              <Route index element={<ProjectOverviewTab />} />
              <Route path="activity" element={<ProjectActivityTab />} />
              <Route path="issues" element={<ProjectIssuesTab />} />
            </Route>
            <Route path="settings/:section?" element={<SettingsPage />} />
            <Route path="settings/labels" element={<LabelSettingsPage />} />
            <Route path="trash" element={<TrashPage />} />
          </Route>
        </Routes>
      </TabsProvider>
    </AuthGate>
  );
}
