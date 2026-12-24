import type { HabitItem } from '../types';

/**
 * Default weekly habits matching your schedule (0=Sun .. 6=Sat).
 */
export function createDefaultHabits(): HabitItem[] {
  return [
    { id: 'habit-routine', name: 'Morning / Night routine', days: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'habit-study', name: 'University study', days: [0, 1, 2, 3, 4, 5] },
    { id: 'habit-eat', name: 'Eat healthy', days: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'habit-gym', name: 'Gym / workout', days: [6] },
    { id: 'habit-trash', name: 'Throw out trash', days: [2, 5] },
    { id: 'habit-clean', name: 'Clean bedroom', days: [6] },
    { id: 'habit-laundry', name: 'Wash clothes', days: [6] },
    { id: 'habit-family', name: 'Communicate family', days: [6] },
    { id: 'habit-mealprep', name: 'Meal prep', days: [2, 6] },
    { id: 'habit-groceries', name: 'Groceries', days: [5] },
    { id: 'habit-languages', name: 'Arabic + Dutch', days: [3] },
    { id: 'habit-sleep', name: '7-8H+ of sleep', days: [0, 1, 2, 3, 4, 5, 6] },
  ];
}
