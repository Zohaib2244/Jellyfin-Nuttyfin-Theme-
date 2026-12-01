/** The TV route table. Login and the player are the desktop app's own pages (both already work with a remote). */
import type { RouteDef } from '../routes';
import { libraryPage } from './pages/library';

export const tvRoutes: readonly RouteDef[] = [
  { name: 'login', pattern: '/login', auth: false, chrome: 'none', load: () => import('../pages/login') },
  { name: 'home', pattern: '/', nav: 'home', load: () => import('./pages/home') },
  { name: 'home', pattern: '/home/:tab?', nav: 'home', load: () => import('./pages/home') },
  { name: 'films', pattern: '/films', nav: 'library', load: async () => ({ default: libraryPage('movie') }) },
  { name: 'shows', pattern: '/shows', nav: 'library', load: async () => ({ default: libraryPage('series') }) },
  { name: 'movies', pattern: '/movies', nav: 'library', load: async () => ({ default: libraryPage('movie') }) },
  { name: 'title', pattern: '/title/:id', nav: 'library', load: () => import('./pages/title') },
  { name: 'search', pattern: '/search', load: () => import('./pages/search') },
  { name: 'favourites', pattern: '/favourites/:tab?', nav: 'favourites', load: () => import('./pages/favourites') },
  { name: 'requests', pattern: '/requests/:tab?', nav: 'requests', load: () => import('./pages/requests') },
  { name: 'discover', pattern: '/discover/:type/:id', nav: 'requests', load: () => import('./pages/discover') },
  { name: 'me', pattern: '/me', load: () => import('./pages/me') },
  { name: 'watch', pattern: '/watch/:id', chrome: 'none', load: () => import('../pages/watch') },
];
