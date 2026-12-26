import { API_URL, getToken, http } from './core';
import type { LogEntry, NowPlaying, SpotifyAlbum, SpotifyRange, Suggestion } from '../../types';

// =====================================================================
// Spotify (vía Serverless endpoints)
// =====================================================================
export const getSpotifyStatus = () =>
  http.get<{ configured: boolean; redirectUri: string }>('/spotify/status').then((r) => r.data);
export const spotifyLoginUrl = () => `${API_URL}/spotify/login?token=${encodeURIComponent(getToken() || '')}`;
export const disconnectSpotify = () => http.delete<{ ok: true }>('/spotify').then((r) => r.data);
export const getNowPlaying = () =>
  http.get<NowPlaying>('/spotify/now-playing', { params: { _t: Date.now() } }).then((r) => r.data);
export const getPublicSpotifyLive = (username: string) =>
  http.get<NowPlaying>('/spotify/live', { params: { username, _t: Date.now() } }).then((r) => r.data);
export const getSpotifyRecent = () =>
  http.get<{ albums: SpotifyAlbum[] }>('/spotify/recent').then((r) => r.data.albums);
export const getSpotifyTopAlbums = (range: SpotifyRange) =>
  http.get<{ albums: SpotifyAlbum[] }>('/spotify/top-albums', { params: { range } }).then((r) => r.data.albums);
export const getSpotifySaved = () =>
  http.get<{ albums: SpotifyAlbum[] }>('/spotify/saved-albums').then((r) => r.data.albums);
export const getSuggestions = () =>
  http.get<{ suggestions: Suggestion[] }>('/spotify/suggestions').then((r) => r.data.suggestions);
export const dismissSuggestion = (id: string) =>
  http.post<{ ok: true }>(`/spotify/suggestions/${id}/dismiss`).then((r) => r.data);
export const addSuggestionToWatchlist = (id: string) =>
  http.post<{ ok: true; wantToListen: boolean; mbid: string }>(`/spotify/suggestions/${id}/watchlist`).then((r) => r.data);
export const acceptSuggestion = (id: string, data: { rating?: number | null; review?: string }) =>
  http.post<LogEntry>(`/spotify/suggestions/${id}/accept`, data).then((r) => r.data);
