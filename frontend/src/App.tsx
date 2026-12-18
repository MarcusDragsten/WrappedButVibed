import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { HomePage } from './pages/HomePage';
import { HostDashboardPage } from './pages/HostDashboardPage';
import { HostGamePage } from './pages/HostGamePage';
import { IntakePage } from './pages/IntakePage';
import { PlayerPage } from './pages/PlayerPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { QuizStudioPage } from './pages/QuizStudioPage';
import { SharedTeamWrappedPage, TeamWrappedPage } from './pages/TeamWrappedPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/submit/:token" element={<IntakePage />} />
        <Route path="/wrapped/:token" element={<SharedTeamWrappedPage />} />
        <Route path="/host" element={<HostDashboardPage />} />
        <Route path="/host/quizzes/:quizId" element={<QuizStudioPage />} />
        <Route path="/host/quizzes/:quizId/wrapped" element={<TeamWrappedPage />} />
        <Route path="/host/game/:pin" element={<HostGamePage />} />
        <Route path="/join" element={<PlayerPage />} />
        <Route path="/join/:pin" element={<PlayerPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
