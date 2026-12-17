import { describe, expect, it } from 'vitest';
import { DEFAULT_CALENDAR_CONFIG, parseCalendarConfig } from '../src/modules/worlds';

describe('Worlds Calendar Config', () => {
  it('parses valid calendar JSON and falls back cleanly on malformed input', () => {
    const custom = parseCalendarConfig(
      JSON.stringify({
        epochLabel: 'After the Sundering',
        daysPerWeek: 10,
        months: [{ name: 'Ash', days: 40 }],
      }),
    );
    expect(custom.epochLabel).toBe('After the Sundering');
    expect(custom.daysPerWeek).toBe(10);
    expect(custom.months).toEqual([{ name: 'Ash', days: 40 }]);

    const fallback = parseCalendarConfig('{bad json');
    expect(fallback.epochLabel).toBe(DEFAULT_CALENDAR_CONFIG.epochLabel);
    expect(fallback.months.length).toBe(DEFAULT_CALENDAR_CONFIG.months.length);
  });
});
