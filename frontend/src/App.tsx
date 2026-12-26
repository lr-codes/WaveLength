import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LogModalProvider } from './context/LogModalContext';
import { AlbumActionsProvider } from './context/AlbumActionsContext';
import { LongPressProvider } from './context/LongPressContext';
import { SpotifySuggestionsProvider } from './context/SpotifySuggestionsContext';
import { NowPlayingProvider } from './context/NowPlayingContext';
import { AlbumTransitionProvider } from './context/AlbumTransitionContext';
import Header from './components/layout/Header';
import Footer from './components/layout/Footer';
import BottomNav from './components/layout/BottomNav';
import ProtectedRoute from './components/layout/ProtectedRoute';
import { SkeletonRows } from './components/common/Skeleton';

const Home = lazy(() => import('./pages/Home'));
const Search = lazy(() => import('./pages/Search'));
const Lists = lazy(() => import('./pages/Lists'));
const Recommendations = lazy(() => import('./pages/Recommendations'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const AlbumDetail = lazy(() => import('./pages/AlbumDetail'));
const ArtistProfile = lazy(() => import('./pages/ArtistProfile'));
const Profile = lazy(() => import('./pages/Profile'));
const Settings = lazy(() => import('./pages/Settings'));
const AuthPage = lazy(() => import('./pages/AuthPage'));

function PageFallback() {
  return (
    <div className="container page" aria-busy="true">
      <SkeletonRows count={5} />
    </div>
  );
}

function ProfileRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? <Navigate to={`/u/${user.username}`} replace /> : <Navigate to="/login" replace />;
}

function AnimatedRoutes() {
  const location = useLocation();
  const st = location.state as { fromNowPlaying?: boolean; fromAlbumTransition?: boolean } | null;
  const skipAnim = Boolean(st?.fromNowPlaying || st?.fromAlbumTransition);
  return (
    <div key={location.pathname} className={skipAnim ? '' : 'page-transition'}>
      <Suspense fallback={<PageFallback />}>
        <Routes location={location}>
          <Route path="/" element={<Home />} />
          <Route path="/search" element={<Search />} />
          <Route path="/lists" element={<Lists />} />
          <Route path="/recommendations" element={<ProtectedRoute><Recommendations /></ProtectedRoute>} />
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route path="/album/:mbid" element={<AlbumDetail />} />
          <Route path="/artist/name/:name" element={<ArtistProfile />} />
          <Route path="/artist/:id" element={<ArtistProfile />} />
          <Route path="/u/:username" element={<Profile />} />
          <Route path="/profile" element={<ProfileRedirect />} />
          <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AlbumTransitionProvider>
          <LogModalProvider>
            <AlbumActionsProvider>
              <LongPressProvider>
                <SpotifySuggestionsProvider>
                  <NowPlayingProvider>
                    <div className="app">
                      <Header />
                      <main className="main">
                        <AnimatedRoutes />
                      </main>
                      <Footer />
                      <BottomNav />
                    </div>
                  </NowPlayingProvider>
                </SpotifySuggestionsProvider>
              </LongPressProvider>
            </AlbumActionsProvider>
          </LogModalProvider>
        </AlbumTransitionProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}