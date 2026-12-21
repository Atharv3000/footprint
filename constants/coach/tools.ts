/** Secondary features live here instead of adding more cards or tabs to Today. */
export const TOOL_GROUPS = [
  { id: 'training', title: 'Training', items: [
    { id: 'machine', title: 'Machine scanner', subtitle: 'Photograph a gym machine to see how to use it', icon: 'scan-outline' },
    { id: 'sets', title: 'Set log & split', subtitle: 'Weights, completed sets and your workout rotation', icon: 'barbell-outline' },
    { id: 'exercises', title: 'Exercise progress', subtitle: 'Individual lifts, history and body measurements', icon: 'analytics-outline' },
  ] },
  { id: 'challenges', title: 'Together', items: [
    { id: 'countries', title: 'Country quests', subtitle: 'Walk a border with friends', icon: 'earth-outline' },
    { id: 'calories', title: 'Calorie challenges', subtitle: 'Shared cut or bulk targets', icon: 'flame-outline' },
    { id: 'goals', title: 'Daily, weekly & squad goals', subtitle: 'Goals that follow your saved activities', icon: 'flag-outline' },
    { id: 'qr', title: 'Friend pass', subtitle: 'Share or scan a friend QR code', icon: 'qr-code-outline' },
  ] },
  { id: 'progress', title: 'Progress', items: [
    { id: 'photos', title: 'Progress photos', subtitle: 'Your check-ins and before/after comparisons', icon: 'images-outline' },
    { id: 'races', title: 'Race insights', subtitle: 'Estimates from your recorded walks and runs', icon: 'speedometer-outline' },
    { id: 'exercises', title: 'Exercise progress', subtitle: 'Charts for individual lifts and BMI', icon: 'analytics-outline' },
  ] },
  { id: 'nutrition', title: 'Food & companion', items: [
    { id: 'food', title: 'Food library', subtitle: 'Foods, recipes and product barcode scanning', icon: 'restaurant-outline' },
    { id: 'recipe', title: 'Recipe reader', subtitle: 'Read an ingredient list or recipe photo', icon: 'document-text-outline' },
    { id: 'nutrition-pet', title: 'Pip’s food diary', subtitle: 'Hunger, fullness and your nutrition goal', icon: 'paw-outline' },
  ] },
] as const;
export type ToolId = typeof TOOL_GROUPS[number]['items'][number]['id'];
export const toolById = (id: string) => TOOL_GROUPS.flatMap(g => [...g.items]).find(t => t.id === id);
