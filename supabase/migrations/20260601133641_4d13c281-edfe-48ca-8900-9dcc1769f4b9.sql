ALTER TABLE public.profiles ALTER COLUMN currency SET DEFAULT 'ZAR';
ALTER TABLE public.accounts ALTER COLUMN currency SET DEFAULT 'ZAR';
UPDATE public.profiles SET currency = 'ZAR' WHERE currency = 'USD';
UPDATE public.accounts SET currency = 'ZAR' WHERE currency = 'USD';