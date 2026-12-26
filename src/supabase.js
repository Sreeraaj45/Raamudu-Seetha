import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL || 'https://yqcradrnynczmaintvue.supabase.co'
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_qIjUNVD1Tf-NCudMgjhKog_fz-0cJbq'

export const supabase = url && key ? createClient(url, key) : null
