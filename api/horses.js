import { jsonHandler } from '../lib/http.js';
import { getHorses } from '../lib/netkeiba.js';

export default jsonHandler(getHorses, 60);
