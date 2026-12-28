import { jsonHandler } from '../lib/http.js';
import { getOdds } from '../lib/netkeiba.js';

export default jsonHandler(getOdds, 20);
