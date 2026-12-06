import { createClient } from "@supabase/supabase-js";

const url = import.meta.env?.VITE_SUPABASE_URL;
const key = import.meta.env?.VITE_SUPABASE_ANON_KEY;

// These are public client credentials. Database access must be governed by Supabase RLS.
export const supabase = createClient(
  url || "https://unconfigured.supabase.co",
  key || "unconfigured",
  {
    global: {
      fetch: (input, init = {}) => {
        if (!url || !key)
          return Promise.reject(
            new Error(
              "Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.",
            ),
          );
        return fetch(input, {
          ...init,
          signal: init.signal || AbortSignal.timeout(15000),
        });
      },
    },
  },
);
