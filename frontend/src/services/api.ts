// Barrel re-export de los módulos de API por dominio (compatibilidad total con `import * as api`)
export { http as default } from './api/core';
export * from './api/core';
export * from './api/auth';
export * from './api/albums';
export * from './api/diary';
export * from './api/lists';
export * from './api/csv';
export * from './api/spotify';
export * from './api/social';
export * from './api/recommendations';
export * from './api/leaderboard';
export * from './api/bugs';
export * from './api/push';
