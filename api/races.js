import { jsonHandler } from '../lib/http.js';
import { getRaces } from '../lib/netkeiba.js';

export default jsonHandler(getRaces, 120);
