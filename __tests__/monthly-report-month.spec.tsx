import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Reports from '../pages/Reports';
import { db } from '../services/db';
import { Role } from '../types';

vi.mock('../services/db', () => ({
    db: {
        getStudents: vi.fn().mockResolvedValue([]),
        getClasses: vi.fn().mockResolvedValue([]),
        getAttendanceRange: vi.fn().mockResolvedValue([]),
        getDismissalsByDateRange: vi.fn().mockResolvedValue([])
    }
}));

vi.mock('../services/settings', () => ({
    appSettings: {
        load: vi.fn().mockResolvedValue({ attendance_settings: { tracking_start_date: '2020-01-01' } }),
        subscribe: vi.fn()
    }
}));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
});

async function openMonthlyReport() {
    render(<Reports user={{ id: 'admin', username: 'admin', name: 'Admin', role: Role.SCHOOL_ADMIN }} />);
    await screen.findByRole('button', { name: 'عرض التقرير' });
    return screen.getByLabelText<HTMLInputElement>('الشهر');
}

it('keeps the last valid report month when the month field is cleared', async () => {
    const picker = await openMonthlyReport();
    const previousMonth = picker.value;
    fireEvent.change(picker, { target: { value: '' } });
    expect(picker.value).toBe(previousMonth);
    expect(screen.getByRole('button', { name: 'عرض التقرير' })).toBeTruthy();
});

it('queries the entire selected calendar month, including leap day', async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    const picker = await openMonthlyReport();
    fireEvent.change(picker, { target: { value: '2024-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'عرض التقرير' }));
    await waitFor(() => expect(db.getAttendanceRange).toHaveBeenCalledWith('2024-02-01', '2024-02-29'));
});
