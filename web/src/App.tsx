import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import AdminLayout from './layouts/AdminLayout';
import LoginPage from './pages/Login';
import DashboardPage from './pages/Dashboard';
import PostList from './pages/Post/List';
import PostEdit from './pages/Post/Edit';
import AccountList from './pages/Account/List';
import WorkflowPage from './pages/Workflow';
import NotesPage from './pages/Notes';
import AiModelPage from './pages/AiModel';
import PublishPage from './pages/Publish';
import CrawlerPage from './pages/Crawler';
import AutoAcquirePage from './pages/AutoAcquire';
import ReplyCommentsPage from './pages/ReplyComments';
import WeiboPage from './pages/Weibo';
import TwitterPage from './pages/Twitter';
import BilibiliPage from './pages/Bilibili';
import XiaoyuzhouPage from './pages/Xiaoyuzhou';
import VideoGeneratorPage from './pages/VideoGenerator';
import SubscriptionPage from './pages/Subscription';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="workflow" element={<WorkflowPage />} />
          <Route path="notes" element={<NotesPage />} />
          <Route path="crawler" element={<CrawlerPage />} />
          <Route path="publish" element={<PublishPage />} />
          <Route path="post" element={<PostList />} />
          <Route path="post/create" element={<PostEdit />} />
          <Route path="post/edit/:id" element={<PostEdit />} />
          <Route path="account" element={<AccountList />} />
          <Route path="ai-model" element={<AiModelPage />} />
          <Route path="subscription" element={<SubscriptionPage />} />
          <Route path="auto-acquire" element={<AutoAcquirePage />} />
          <Route path="reply-comments" element={<ReplyCommentsPage />} />
          <Route path="weibo" element={<WeiboPage />} />
          <Route path="twitter" element={<TwitterPage />} />
          <Route path="bilibili" element={<BilibiliPage />} />
          <Route path="xiaoyuzhou" element={<XiaoyuzhouPage />} />
          <Route path="video-generator" element={<VideoGeneratorPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
