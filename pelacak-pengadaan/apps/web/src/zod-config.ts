// Diimpor paling awal di main.tsx: Zod membaca pengaturan ini saat skema dibuat, yaitu saat @pelacak/shared dimuat.
// Content-Security-Policy melarang eval. Tanpa jitless, Zod mencoba Function('') untuk mempercepat validasi, dan
// browser mencatatnya sebagai pelanggaran CSP walaupun Zod lalu memakai jalur biasa.
import { z } from 'zod';

z.config({ jitless: true });
