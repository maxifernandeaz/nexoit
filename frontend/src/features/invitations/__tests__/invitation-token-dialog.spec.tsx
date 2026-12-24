import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { InvitationTokenDialog } from '../components/invitation-token-dialog';

describe('InvitationTokenDialog', () => {
  const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE';

  it('permite copiar tanto el token como el enlace con fragmento', async () => {
    const user = userEvent.setup();
    const writeTextMock = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);

    render(
      <InvitationTokenDialog open onOpenChange={vi.fn()} token={token} />,
    );

    await user.click(screen.getByRole('button', { name: 'Copiar token' }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(token);
    });

    await user.click(screen.getByRole('button', { name: 'Copiar enlace' }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/invitations/accept#token=${token}`,
      );
    });
  });
});
