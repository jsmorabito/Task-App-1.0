import { Route, Routes } from 'react-router';
import { IssueDetailPage } from './routes/IssueDetailPage';
import { IssueListPage } from './routes/IssueListPage';
import { Layout } from './routes/Layout';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<IssueListPage />} />
        <Route path="team/:teamKey" element={<IssueListPage />} />
        <Route path="issue/:ref" element={<IssueDetailPage />} />
      </Route>
    </Routes>
  );
}
