import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/dm-sans';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles-drawing.css';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

createRoot(container).render(<App />);
