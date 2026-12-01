export interface CategoryRef {
  id: number;
  name: string;
  kind: 'need' | 'want' | 'saving';
}

export interface LearnedRule {
  keyword: string;
  category_id: number;
  hits: number;
}

export const DEFAULT_KEYWORD_RULES: Array<{ keywords: string[]; categoryName: string }> = [
  { keywords: ['rent', 'landlord', 'apartment', 'lease', 'mortgage', 'house rent', 'hostel'], categoryName: 'Rent' },
  { keywords: ['electric', 'electricity', 'water', 'gas bill', 'internet', 'wifi', 'broadband', 'utility', 'utilities', 'phone bill', 'mobile bill', 'k-electric', 'lesco', 'iesco', 'wapda', 'ssgc', 'sngpl', 'ptcl', 'nayatel', 'stormfiber', 'jazz', 'zong', 'telenor', 'ufone'], categoryName: 'Utilities' },
  { keywords: ['grocery', 'groceries', 'supermarket', 'walmart', 'costco', 'aldi', 'trader joe', 'whole foods', 'kroger', 'mart', 'fresh market', 'veggies', 'milk', 'bread', 'imtiaz', 'alfatah', 'chase up', 'carrefour', 'naheed', 'metro cash', 'sabzi', 'atta'], categoryName: 'Groceries' },
  { keywords: ['uber', 'lyft', 'taxi', 'cab', 'metro', 'bus', 'train', 'subway', 'fuel', 'petrol', 'gas station', 'parking', 'toll', 'transit', 'careem', 'indrive', 'bykea', 'rickshaw', 'daewoo', 'pso', 'shell', 'total parco'], categoryName: 'Transport' },
  { keywords: ['pharmacy', 'doctor', 'hospital', 'clinic', 'medicine', 'dental', 'dentist', 'health', 'meds', 'cvs', 'walgreens', 'shifa', 'aga khan', 'chughtai', 'dawaai', 'serene'], categoryName: 'Health' },
  { keywords: ['tuition', 'course', 'udemy', 'coursera', 'book', 'books', 'school', 'college', 'education', 'workshop', 'university', 'academy'], categoryName: 'Education' },
  { keywords: ['lunch', 'dinner', 'breakfast', 'brunch', 'restaurant', 'cafe', 'coffee', 'tea', 'chai', 'starbucks', 'bistro', 'pizza', 'burger', 'snack', 'bakery', 'biryani', 'karahi', 'naan', 'paratha', 'dhaba', 'gloria jeans', 'second cup', 'samosa'], categoryName: 'Dining Out' },
  { keywords: ['uber eats', 'ubereats', 'doordash', 'grubhub', 'foodpanda', 'deliveroo', 'delivery', 'takeout', 'swiggy', 'zomato', 'cheezious', 'krave mart'], categoryName: 'Food Delivery' },
  { keywords: ['netflix', 'spotify', 'hulu', 'disney', 'apple music', 'youtube premium', 'icloud', 'adobe', 'subscription', 'prime', 'chatgpt', 'dropbox', 'gym', 'tamasha', 'tapmad'], categoryName: 'Subscriptions' },
  { keywords: ['cinema', 'movie', 'theater', 'concert', 'game', 'steam', 'playstation', 'xbox', 'bowling', 'ticket', 'amusement', 'nueplex', 'cinepax'], categoryName: 'Entertainment' },
  { keywords: ['amazon', 'target', 'zara', 'h&m', 'nike', 'mall', 'clothes', 'shoes', 'electronics', 'shopping', 'ikea', 'gadget', 'daraz', 'khaadi', 'gul ahmed', 'sapphire', 'outfitters', 'bata', 'service shoes'], categoryName: 'Shopping' },
  { keywords: ['flight', 'airline', 'hotel', 'airbnb', 'booking.com', 'expedia', 'resort', 'luggage', 'travel', 'pia', 'airblue', 'sereneair', 'flyjinnah'], categoryName: 'Travel' },
  { keywords: ['salon', 'haircut', 'barber', 'skincare', 'cosmetics', 'sephora', 'spa', 'grooming', 'parlour'], categoryName: 'Personal Care' },
];

export function normalizeText(text: string): string {
  return text.toLowerCase().trim().replace(/\s+/g, ' ');
}

export function extractMerchantKey(merchant: string, note = ''): string {
  const base = normalizeText(merchant || note);
  if (!base) return '';
  // Remove trailing numbers/order IDs like "#1234"
  return base.replace(/#\d+/g, '').trim();
}

export function autoCategorize(
  text: string,
  categories: CategoryRef[],
  learnedRules: LearnedRule[] = []
): CategoryRef | null {
  const normalized = normalizeText(text);
  if (!normalized || categories.length === 0) return null;

  const catById = new Map<number, CategoryRef>();
  const catByName = new Map<string, CategoryRef>();
  for (const cat of categories) {
    catById.set(cat.id, cat);
    catByName.set(cat.name.toLowerCase(), cat);
  }

  // 1. Check user-learned rules first (longest keyword + highest hits priority)
  const sortedLearned = [...learnedRules].sort((a, b) => {
    const lenDiff = b.keyword.length - a.keyword.length;
    return lenDiff !== 0 ? lenDiff : b.hits - a.hits;
  });

  for (const rule of sortedLearned) {
    const kw = normalizeText(rule.keyword);
    if (kw && normalized.includes(kw)) {
      const cat = catById.get(rule.category_id);
      if (cat) return cat;
    }
  }

  // 2. Check built-in keyword rules (prefer longer/more specific keywords first, e.g., "uber eats" before "uber")
  const flatRules: Array<{ keyword: string; categoryName: string }> = [];
  for (const group of DEFAULT_KEYWORD_RULES) {
    for (const kw of group.keywords) {
      flatRules.push({ keyword: kw, categoryName: group.categoryName });
    }
  }
  flatRules.sort((a, b) => b.keyword.length - a.keyword.length);

  for (const rule of flatRules) {
    if (normalized.includes(rule.keyword)) {
      const cat = catByName.get(rule.categoryName.toLowerCase());
      if (cat) return cat;
    }
  }

  // 3. Match category name directly if mentioned in text
  for (const cat of categories) {
    if (normalized.includes(cat.name.toLowerCase())) {
      return cat;
    }
  }

  return catByName.get('other') || null;
}

/**
 * Parse a spoken phrase such as "spent 500 on lunch" or "paid 12.50 at starbucks for coffee"
 */
export function parseVoiceExpense(
  transcript: string,
  categories: CategoryRef[],
  learnedRules: LearnedRule[] = []
): {
  amount: number | null;
  merchant: string;
  note: string;
  categoryId: number | null;
  categoryName: string | null;
} {
  const cleaned = transcript.trim();
  const amountMatch = cleaned.match(/(\d+(?:[.,]\d{1,2})?)/);
  const amount = amountMatch ? Number(amountMatch[1].replace(',', '.')) : null;

  // Extract merchant / note phrases
  let note = cleaned;
  let merchant = '';

  const atMatch = cleaned.match(/\b(?:at|from|to)\s+([a-zA-Z0-9\s&'-]+?)(?:\s+(?:for|on)\b|$)/i);
  if (atMatch) {
    merchant = atMatch[1].trim();
  }

  const onForMatch = cleaned.match(/\b(?:on|for)\s+([a-zA-Z0-9\s&'-]+)$/i);
  if (onForMatch) {
    note = onForMatch[1].trim();
    if (!merchant) {
      merchant = onForMatch[1].trim();
    }
  }

  const matchedCat = autoCategorize(`${merchant} ${note} ${cleaned}`, categories, learnedRules);

  return {
    amount: amount && !Number.isNaN(amount) ? amount : null,
    merchant: merchant ? merchant.charAt(0).toUpperCase() + merchant.slice(1) : '',
    note,
    categoryId: matchedCat ? matchedCat.id : null,
    categoryName: matchedCat ? matchedCat.name : null,
  };
}
