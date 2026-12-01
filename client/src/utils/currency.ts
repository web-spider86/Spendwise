export interface CurrencyOption {
  code: string;
  name: string;
}

const POPULAR_CURRENCIES: CurrencyOption[] = [
  { code: 'PKR', name: 'Pakistani Rupee (Rs)' },
  { code: 'USD', name: 'US Dollar ($)' },
  { code: 'EUR', name: 'Euro (€)' },
  { code: 'GBP', name: 'British Pound (£)' },
  { code: 'AED', name: 'UAE Dirham (د.إ)' },
  { code: 'SAR', name: 'Saudi Riyal (﷼)' },
  { code: 'INR', name: 'Indian Rupee (₹)' },
  { code: 'CAD', name: 'Canadian Dollar ($)' },
  { code: 'AUD', name: 'Australian Dollar ($)' },
  { code: 'JPY', name: 'Japanese Yen (¥)' },
  { code: 'CNY', name: 'Chinese Yuan (¥)' },
  { code: 'TRY', name: 'Turkish Lira (₺)' },
  { code: 'QAR', name: 'Qatari Riyal' },
  { code: 'KWD', name: 'Kuwaiti Dinar' },
  { code: 'OMR', name: 'Omani Rial' },
  { code: 'BHD', name: 'Bahraini Dinar' },
  { code: 'MYR', name: 'Malaysian Ringgit' },
  { code: 'SGD', name: 'Singapore Dollar' },
  { code: 'BDT', name: 'Bangladeshi Taka' },
  { code: 'CHF', name: 'Swiss Franc' },
];

function buildAllCurrencies(): CurrencyOption[] {
  const seen = new Map<string, CurrencyOption>();
  for (const c of POPULAR_CURRENCIES) {
    seen.set(c.code, c);
  }

  try {
    const intlAny = Intl as unknown as {
      supportedValuesOf?: (key: string) => string[];
      DisplayNames?: new (locales: string[], opts: { type: string }) => { of: (code: string) => string | undefined };
    };
    const codes = intlAny.supportedValuesOf?.('currency') || [];
    const displayNames = intlAny.DisplayNames ? new intlAny.DisplayNames(['en'], { type: 'currency' }) : null;

    for (const code of codes) {
      if (!seen.has(code)) {
        const label = displayNames?.of(code) || code;
        seen.set(code, { code, name: label });
      }
    }
  } catch {
    // fallback to POPULAR_CURRENCIES
  }

  return Array.from(seen.values());
}

export const ALL_CURRENCIES: CurrencyOption[] = buildAllCurrencies();
export const SUPPORTED_CURRENCIES = ALL_CURRENCIES.map((c) => ({
  code: c.code,
  label: `${c.code} — ${c.name}`,
}));

export function formatMoney(amount: number, currency = 'USD'): string {
  const code = (currency || 'USD').toUpperCase();
  try {
    const locale = code === 'PKR' ? 'en-PK' : 'en-US';
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      maximumFractionDigits: code === 'JPY' || code === 'PKR' || code === 'KRW' ? 0 : 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}
