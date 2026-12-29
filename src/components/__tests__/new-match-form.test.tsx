/**
 * Starting a match from the form: the seat tokens it shows, the clock field, and the tokens coming back on
 * the match page after "Watch the match".
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NewMatchForm } from '../new-match-form';
import { LiveMatch } from '../live-match';
import { GAME_IDS } from '@/lib/arena/games';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-chessboard', () => ({ Chessboard: () => null }));
jest.mock('lucide-react', () => ({ Play: () => null, Pause: () => null, SkipForward: () => null, SkipBack: () => null, Gauge: () => null }));

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => {
  sessionStorage.clear();
  fetchMock = jest.fn();
  global.fetch = fetchMock;
});

describe('NewMatchForm', () => {
  it('shows a seat token after starting, and keeps it for the match page', async () => {
    fetchMock.mockReturnValue(json(201, { match: { id: 'm1' }, tokens: { white: 'tok-white' } }));
    render(<NewMatchForm />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start match' })));

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ game: 'chess', white: { kind: 'external' }, black: { kind: 'house' }, turnTimeoutMs: 120_000 });
    expect(screen.getAllByText(/tok-white/).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Watch the match/ })).toHaveAttribute('href', '/matches/m1');
    expect(JSON.parse(sessionStorage.getItem('bot-arena:tokens:m1')!)).toEqual({ white: 'tok-white' });
  });

  it('starts Connect Four with red and yellow seats and its house bots', async () => {
    fetchMock.mockReturnValue(json(201, { match: { id: 'm2' }, tokens: { red: 'tok-red' } }));
    render(<NewMatchForm />);
    fireEvent.click(screen.getByRole('radio', { name: 'Connect Four' }));
    expect(screen.getByRole('option', { name: 'Deep Minimax (8-ply search)' })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start match' })));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ game: 'connect4', red: { kind: 'external' }, yellow: { kind: 'house', bot: 'search-engine' } });
  });

  it('opens on a rematch, and sends its seats, clock and start position', async () => {
    fetchMock.mockReturnValue(json(201, { match: { id: 'm8' }, tokens: { black: 'tok' } }));
    const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    render(<NewMatchForm initialStart={fen} rematch={{ game: 'chess', turnTimeoutMs: 300_000, chat: true, startPosition: fen, seats: { white: { kind: 'house', bot: 'strong-engine' }, black: { kind: 'external', name: 'Claude' } } }} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start match' })));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ game: 'chess', white: { kind: 'house', bot: 'strong-engine' }, black: { kind: 'external', name: 'Claude' }, turnTimeoutMs: 300_000, chat: true, startPosition: fen });
    expect(screen.queryByText(/start position/i)).not.toBeInTheDocument();
  });

  it('seats up to six at Hold\'em, and two everywhere else', async () => {
    fetchMock.mockReturnValue(json(201, { match: { id: 'm9' }, tokens: { p1: 'tok-p1' } }));
    render(<NewMatchForm />);
    expect(screen.queryByLabelText('Players')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: "Texas Hold'em" }));
    fireEvent.change(screen.getByLabelText('Players'), { target: { value: '4' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start match' })));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ game: 'holdem', p1: { kind: 'external' }, p4: { kind: 'house' } });
    expect(body.p5).toBeUndefined();
  });

  it('starts Checkers and 9x9 Go with black and white seats and their house bots', async () => {
    fetchMock.mockReturnValue(json(201, { match: { id: 'm3' }, tokens: { black: 'tok-black' } }));
    const { unmount } = render(<NewMatchForm />);
    fireEvent.click(screen.getByRole('radio', { name: 'Checkers' }));
    expect(screen.getByRole('option', { name: 'Deep Minimax (6-ply search)' })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start match' })));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ game: 'checkers', black: { kind: 'external' }, white: { kind: 'house', bot: 'search-engine' } });
    unmount();

    fetchMock.mockClear();
    fetchMock.mockReturnValue(json(201, { match: { id: 'm4' }, tokens: { black: 'tok-black' } }));
    render(<NewMatchForm />);
    fireEvent.click(screen.getByRole('radio', { name: 'Go (9×9)' }));
    expect(screen.getByRole('option', { name: 'Monte Carlo (UCB1 playouts)' })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start match' })));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ game: 'go', black: { kind: 'external' }, white: { kind: 'house', bot: 'search-engine' } });
  });

  it('starts Battleship with blue and red seats and its house bots', async () => {
    fetchMock.mockReturnValue(json(201, { match: { id: 'm5' }, tokens: { blue: 'tok-blue' } }));
    render(<NewMatchForm />);
    fireEvent.click(screen.getByRole('radio', { name: 'Battleship' }));
    expect(screen.getByRole('option', { name: 'Probability Density (fleet heatmap)' })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start match' })));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ game: 'battleship', blue: { kind: 'external' }, red: { kind: 'house', bot: 'search-engine' } });
  });

  it("starts Texas Hold'em with p1 and p2 seats and its house bots", async () => {
    fetchMock.mockReturnValue(json(201, { match: { id: 'm6' }, tokens: { p1: 'tok-p1' } }));
    render(<NewMatchForm />);
    fireEvent.click(screen.getByRole('radio', { name: "Texas Hold'em" }));
    expect(screen.getByRole('option', { name: 'Equity Monte Carlo (pot odds)' })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start match' })));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ game: 'holdem', p1: { kind: 'external' }, p2: { kind: 'house', bot: 'search-engine' } });
  });

  it("starts Liar's Dice with p1 and p2 seats and its house bots", async () => {
    fetchMock.mockReturnValue(json(201, { match: { id: 'm7' }, tokens: { p1: 'tok-p1' } }));
    render(<NewMatchForm />);
    fireEvent.click(screen.getByRole('radio', { name: "Liar's Dice" }));
    expect(screen.getByRole('option', { name: 'Bluff Reader (weighs your bids)' })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start match' })));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ game: 'liarsdice', p1: { kind: 'external' }, p2: { kind: 'house', bot: 'search-engine' } });
  });

  it('shows a picture for every game and opens on the one it was given', () => {
    const { container } = render(<NewMatchForm initialGame="go" />);
    expect(screen.getByRole('radio', { name: 'Go (9×9)' })).toBeChecked();
    expect(screen.getAllByRole('radio')).toHaveLength(GAME_IDS.length);
    expect([...container.querySelectorAll('svg[data-game]')].map((s) => s.getAttribute('data-game')).sort()).toEqual([...GAME_IDS].sort());
    expect(screen.getByText(/9×9 Go with captures/)).toBeInTheDocument();
  });

  it('lets the clock field be cleared and retyped', async () => {
    fetchMock.mockReturnValue(json(201, { match: { id: 'm2' }, tokens: {} }));
    render(<NewMatchForm />);
    const clock = screen.getByLabelText('Seconds per move') as HTMLInputElement;
    fireEvent.change(clock, { target: { value: '' } });
    expect(clock.value).toBe('');
    fireEvent.change(clock, { target: { value: '30' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start match' })));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).turnTimeoutMs).toBe(30_000);
  });

  it('shows the API error', async () => {
    fetchMock.mockReturnValue(json(400, { error: 'Bad seat', code: 'MISSING_SEAT' }));
    render(<NewMatchForm />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start match' })));
    expect(screen.getByRole('alert')).toHaveTextContent('Bad seat');
  });
});

describe('LiveMatch', () => {
  const match = (status: string) => ({
    id: 'm1', game: 'tictactoe', status, startPosition: '.........', moves: [], toMove: 'x', turnTimeoutMs: 120_000,
    players: { x: { name: 'Claude', kind: 'external' }, o: { name: 'Minimax', kind: 'house' } },
    result: status === 'in-progress' ? null : { outcome: 'win', winner: 'o', reason: 'resignation' },
  });

  it('shows the saved seat tokens while the game is live', async () => {
    sessionStorage.setItem('bot-arena:tokens:m1', JSON.stringify({ x: 'tok-x' }));
    fetchMock.mockReturnValue(json(200, match('in-progress')));
    const { unmount } = render(<LiveMatch id="m1" />);
    expect(await screen.findByText('Seat tokens for your agents')).toBeInTheDocument();
    expect(screen.getAllByText(/tok-x/).length).toBeGreaterThan(0);
    unmount();
  });

  it('posts to the message board as a spectator, only when it is on', async () => {
    fetchMock.mockReturnValue(json(200, { ...match('in-progress'), chat: false }));
    const off = render(<LiveMatch id="m1" />);
    expect(await screen.findByRole('switch', { name: 'Message board' })).not.toBeChecked();
    expect(screen.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument();
    off.unmount();
    fetchMock.mockReturnValue(json(200, { ...match('in-progress'), chat: true, messages: [{ at: '', from: 'x', name: 'Claude', text: '<b>hi</b>', ply: 0 }] }));
    const on = render(<LiveMatch id="m1" />);
    expect(await screen.findByText('<b>hi</b>')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), { target: { value: 'nice' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Post' })));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(post[0]).toBe('/api/matches/m1/messages');
    expect(JSON.parse(post[1].body)).toEqual({ text: 'nice' });
    on.unmount();
  });

  it('drops them once the game is over', async () => {
    sessionStorage.setItem('bot-arena:tokens:m1', JSON.stringify({ x: 'tok-x' }));
    fetchMock.mockReturnValue(json(200, match('completed')));
    render(<LiveMatch id="m1" />);
    expect(await screen.findByText(/Match report/)).toBeInTheDocument();
    expect(screen.queryByText('Seat tokens for your agents')).not.toBeInTheDocument();
    expect(sessionStorage.getItem('bot-arena:tokens:m1')).toBeNull();
  });
});
