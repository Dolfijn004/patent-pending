import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/dm-sans';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import { createRoot } from 'react-dom/client';
import App from './App';
// Cascade order: base theme, game screens, drawing toolbar, then responsive
// overrides last so phone breakpoints win over the base rules.
import './styles.css';
import './styles-game.css';
import './styles-drawing.css';
import './styles-responsive.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

createRoot(container).render(<App />);
