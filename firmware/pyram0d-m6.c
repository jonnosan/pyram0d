/* PyraOS 4.03-M6, the C half: two pages of our own behind SAVE/LOAD. Pad 1 = SEND SYSEX: a .syx file from the card's SYX folder goes out on MIDI A,
   B or USB. Pad 2 = RECEIVE SYSEX: a dump from MIDI IN or USB goes into memory, then to the SYX folder as a new file. The hooks into Squarp's code,
   and the messages of the web page, are in pyram0d-m6.s. "Stock" in both files is Squarp's own code.

   Who runs what: the key hook (panel, LED task, or an interrupt) and a computer's CALL only set flags; the Screen task draws from memory; the interrupts
   of MIDI IN and USB (din_in, usb_in; both of priority 6, so they never break into each other) put a dump's bytes into memory that is there already;
   everything else is our own task, priority 1, made at the first use: the card, the memory, the pace of the sending.

   Built and linked by build.py: no floating point, no pointers in constant data, no static variables (all memory is at fixed addresses that stock
   doesn't use, cleared by boot_init at power-on). */
typedef unsigned char u8; typedef signed char s8; typedef unsigned short u16; typedef unsigned u32;
#define F(a) ((a) | 1)
#define R8(a) (*(volatile u8 *)(a))
#define R16(a) (*(volatile u16 *)(a))
#define R32(a) (*(volatile u32 *)(a))
#define NOINLINE __attribute__((noinline))

enum { LIMIT = 120000, BLOCK = 16384, RESERVE = 24576, FILES = 160, ROWS = 5, GAP = 100, UART_GUARD = 700, TX_PACKET = 40 };
enum { NONE, FOLDER, LIST, LOADING, SENDING, PAUSE, STOPPING, RESULT };
enum { OK, NO_FOLDER, NO_FILES, CARD, NO_FILE, TOO_LARGE, NO_MEMORY, EMPTY, NOT_SYSEX, NO_USB, USB_STUCK, STOPPED, CUT, PLAYER, BUSY, STUCK };

struct S {                          /* the status block for the web page: layout 1, never changed without a new number */
    u32 magic; u8 layout, flags; u16 guard; u32 zero[2];
    volatile u32 done, total; volatile u16 mdone, mtotal; volatile u8 state, err, out, job;     /* one PEEK of 16, written masked */
    char name[32];
};
struct J {                          /* the job; the first 55 bytes are used by pyram0d-m6.s, at these offsets */
    volatile u8 port, go, extra, active;    /* extra: a last byte, sent once pos == stop, kept as LAST(byte): 0 = none, and 0 can be sent */
    volatile u32 pos, stop;
    volatile u16 guard, credit;
    u8 *blk[8];
    volatile u32 clk;
    volatile u8 io, incall, want, abort;    /* 52; abort: what broke off the message: STOP or the player */
    u32 total, start, cr, last, moved, movedat, fil[9], got;
    u16 msgs, msgtotal, busy, busymax;
    volatile u16 off, pedal;        /* channels of which a note's end, or a pedal's, was thrown away: made good after the job */
    u8 st, odd, d1;                 /* where the bytes thrown away are: status, 1 = its first data byte (d1) has been */
    u8 pend;
    u8 *raw[8];                     /* what malloc gave; blk is that, rounded up to 16 for the card's DMA */
    u8 pkt[64];
};
struct Entry { char name[31], sfn[13]; u32 size; };
struct P {                          /* the page */
    volatile u8 page;               /* 0 none, 1 open, 2 closing: the task has let go, the Screen task gives stock's page back */
    volatile u8 ack, task, click, halt, out, sel, top, count, pass, rev, drawn, infolder;   /* infolder: the result is of reading the folder, not of a job */
    volatile s8 turn, turn1;
    volatile u8 state;
    volatile u16 total;
    u32 opened, arg;
    volatile u32 held[2];           /* keys whose press stock never saw, so it must not see them let go */
    volatile u32 down[2];           /* keys that are down, all of them, from power-on */
    struct Entry *volatile list;
    volatile u32 shut;              /* when the page closed by itself; 0: it didn't */
};
struct C { u32 fil[9]; u32 dir[10]; struct { u32 size; u16 date, time; u8 attr; char sfn[13]; char *lfn; u32 room; } info; char path[84]; };
#define LAST(b) ((u8)~(b))
_Static_assert(sizeof(struct S) == 64 && sizeof(struct J) <= 256 && sizeof(struct C) <= 192 && sizeof(struct P) <= 160 && sizeof(struct Entry) == 48, "memory map");
_Static_assert(__builtin_offsetof(struct J, pos) == 4 && __builtin_offsetof(struct J, guard) == 12 && __builtin_offsetof(struct J, blk) == 16 &&
               __builtin_offsetof(struct J, clk) == 48 && __builtin_offsetof(struct J, io) == 52 && __builtin_offsetof(struct J, want) == 54, "pyram0d-m6.s");
_Static_assert(__builtin_offsetof(struct S, done) == 16 && __builtin_offsetof(struct S, state) == 28 && __builtin_offsetof(struct C, info) == 76, "layouts");
#define S ((struct S *)0x1000F320)
#define HOSTNAME ((volatile char *)0x1000F360)
#define J ((struct J *)0x1000F3A0)
#define C ((struct C *)0x1000F4A0)
#define P ((struct P *)0x1000F560)
#define STACK ((void *)0x1000F600)
#define LFN ((char *)0x1000FC00)            /* 256 */
#define JOBNAME ((char *)0x1000FD00)        /* 64: the name of a host's job, ours alone (HOSTNAME is the host's, who may write the next one there) */

/* stock's own */
#define tick() ((u32 (*)(void))F(0x080443A8))()
#define delay_until(p, n) ((void (*)(u32 *, u32))F(0x08043F48))(p, n)
#define heap_left() ((u32 (*)(void))F(0x08012384))()
#define malloc(n) ((u8 *(*)(u32))F(0x08011C64))(n)
#define free(p) ((void (*)(void *))F(0x080122D0))(p)
#define small(s, x, y) ((u32 (*)(const char *, int, int, int, int, int))F(0x0803E6E0))(s, 1, 0, 1, x, y)
#define big(s, x, y) ((u32 (*)(const char *, int, int, int, int))F(0x0803E8D4))(s, 0, 1, x, y)
#define width(s) ((u8 (*)(const char *))F(0x0803EB68))(s)
#define clear() ((void (*)(void))F(0x0803E548))()
#define flush() ((void (*)(void))F(0x0803E568))()
#define invert(a, b, c, d) ((void (*)(int, int, int, int))F(0x0803E2D0))(a, b, c, d)
#define frame(a, b, c, d) ((void (*)(int, int, int, int))F(0x0803DE68))(a, b, c, d)
#define redraw() ((void (*)(void))F(0x08079C98))()
#define stock_draw() ((void (*)(void))F(0x08076CDC))()
enum { F_OPEN = 0x0806B31C, F_READ = 0x0806B450, F_CLOSE = 0x0806B7F4, F_OPENDIR = 0x0806B924, F_READDIR = 0x0806B990, F_CLOSEDIR = 0x0806BE70 };
#define DEV 0x1000BF38
#define EP_BUSY (R32(0x50000920) >> 31)
#define USB_UP (R8(DEV + 0x112) == 3)
#define ST(off) R8(R32(0x10000D68) + (off))
#define BITBAND(reg, bit) R32(0x42000000 + ((reg) - 0x40000000) * 32 + (bit) * 4)

static inline u32 mask(void) { u32 p; __asm__ volatile("mrs %0, primask\n cpsid i" : "=r"(p)::"memory"); return p; }
static inline void unmask(u32 p) { __asm__ volatile("msr primask, %0" ::"r"(p) : "memory"); }

/* Core's two command queues (20 words each). TO_CARD: does something wait that SAVE/LOAD's page makes Core do, but for the two that only move its
   cursor (00 and 0F, a turn of DATA)? TO_PLAYER: a Start or Continue? Core empties them at a tick of its clock. Slaved to a clock that has
   stopped it gets none, for up to 7 s */
enum { TO_CARD = 0x1000C78C, TO_PLAYER = 0x1000C788 };
NOINLINE static int waits(u32 queue) {
    u32 p = mask(), q = R32(queue), n = R32(q + 0x38), at = R32(q + 12);
    int hit = 0;
    for (; n; n--) {
        if ((at += 4) >= R32(q + 4)) at = R32(q);
        u32 w = R32(at);
        if (queue == TO_PLAYER) hit |= (w >> 16 & 0xFE) == 0xFA;
        else hit |= (w >> 8 & 0xFFFF) == 0xF56A && (w & 255) && (w & 255) != 15;
    }
    unmask(p);
    return hit;
}
/* the player neither runs, nor is about to, nor has a Start or Continue waiting that would make it */
static int stopped(void) { return !ST(0x1D6) && !R8(0x1000DFB8) && !R8(0x1000BF04) && !waits(TO_PLAYER); }
static int on_page(void) { return ST(0x133) == 4 && !R8(0x2002FAA9) && !R8(0x2002FAAA); }   /* page byte 4 = the card is mounted */
enum { RX_OPEN = 8, LISTEN, GOT, SAVING, SAVED, RX_FAIL };  /* the states of the receiving page, after the sending one's */
static void receive(void), let_go(void), draw_receive(char *t);
static void rx_nomem(void);
#define SHOW(s) (S->state = R8(0x1000E40A) = (s))           /* in the receiving page's status block as well */
#define TAKEN R8(0x1000E440)                                /* an input is still ours: the rest of a dump comes in */
static int can_open(void) { return on_page() && !ST(0x2D5) && !R8(0x1000C7C7) && !P->down[0] && !P->down[1] && !R8(0x1000BEE0) && stopped() && !waits(TO_CARD); }   /* stock's own byte knows 2ND only */

/* ---- start-up: `bl 0x0802B830` came here. CCM keeps what it had, and a stray port would silence an output ---- */
void boot_init(void) {
    for (u32 a = 0x1000F320; a < 0x1000F600; a += 4) R32(a) = 0;
    R32(0x1000F020) = 0;                                    /* the "set up" word of the part that answers the computer */
    for (u32 a = 0x1000E400; a < 0x1000F000; a += 4) R32(a) = 0;
    R8(0x1000E420) = 1;                                     /* RECEIVE begins on MIDI IN */
    S->magic = 0x35305853; S->layout = 1; P->out = S->out = 1;
    ((void (*)(void))F(0x0802B830))();
}

/* ---- the panel task, from scanner_veneer only: from inside a CALL its 400 bytes of stack would get short ---- */
void task(void *x);
void make_task(void) {
    J->want = 0;
    if (P->task) return;
    /* First make sure that its 76 bytes are to be had: when they aren't, xTaskCreate "frees" the stack it was given (0x080449B0), which was
       never the heap's, and free() then hangs the unit with interrupts masked */
    void *room = heap_left() < RESERVE ? 0 : malloc(128);
    if (room) free(room);
    if (room && ((int (*)(void *, const char *, u32, void *, u32, void *, void *, void *))F(0x08043DEC))(
            (void *)task, "Sysex", 384, 0, 1, 0, STACK, 0) == 1) P->task = 1;
    else if (P->state == RX_OPEN) rx_nomem();
    else if (P->page) {                                                         /* the page can still say so, and close */
        P->infolder = !J->active;
        J->active = 0; P->halt = 0;
        S->err = NO_MEMORY; P->state = SHOW(RESULT); S->flags = 1; P->rev++;
    }
}

/* ---- keys: panel task, LED task (which can break into it) or an interrupt. 1 = stock must not see it ---- */
static int key_bit(u32 type, u32 code) {
    u32 k = type & 15;
    switch (type >> 4) {
    case 9: case 8: return code < 16 ? code : -1;
    case 11: case 10: return k < 8 ? 16 + k : -1;
    case 13: case 12: return k < 8 ? 24 + k : -1;
    case 15: case 14: return k < 8 ? 32 + k : -1;
    case 7: case 6: return k < 8 ? 40 + k : -1;
    }
    return -1;
}
int key_hook(u32 type, u32 code) {
    type &= 255; code &= 255;
    int b = key_bit(type, code), up = b >= 0 && !(type >> 4 & 1);
    u32 p = mask(), was = 0, w = b >> 5 & 1, bit = b < 0 ? 0 : 1u << (b & 31);
    if (up) { was = (P->held[w] & bit) != 0; P->held[w] &= ~bit; P->down[w] &= ~bit; }
    if (!P->page && type == 0x90 && code < 2 && can_open()) {
        P->ack = P->click = P->halt = P->turn = P->turn1 = P->count = 0;
        P->pass = 9; P->rev++; P->state = SHOW(FOLDER); S->flags |= 1; P->opened = tick();
        if (code) P->state = SHOW(RX_OPEN);                 /* pad 2 */
        R8(0x1000E421) = R8(0x1000E422) = 0;            /* what a host asked of a page that is gone */
        P->page = 1; P->shut = 0;
        J->want = !P->task;
        was = 1;
    } else if (!P->page && type == 0xD0 && P->shut && ST(0x133) == 4) {     /* on another page a CLICK saves nothing */
        was = (tick() | 1) - P->shut < 1000;                /* a CLICK meant for our list: stock's page behind it stands on SAVE */
        P->shut = was ? tick() | 1 : 0;                     /* and an impatient second one: a second's peace from the last */
    } else if (P->page) {
        was = 1;
        if (type == 0x20 && P->turn < 100) P->turn++;
        if (type == 0x10 && P->turn > -100) P->turn--;
        if (type == 0x21 && P->turn1 < 100) P->turn1++;
        if (type == 0x11 && P->turn1 > -100) P->turn1--;
        if (type == 0xD0) P->click = 1;
        if (type == 0xD0 && !P->task && P->state == RX_FAIL) {      /* there wasn't memory even for our task: see again */
            P->state = SHOW(RX_OPEN); P->rev++; J->want = 1;
        }
        if (type == 0xB3) {
            P->halt = 1;
            if (!P->task && P->state == RX_FAIL) P->page = 2;
            if (!P->task && P->state == RESULT) P->page = 2;    /* no memory for the task: nobody else would close it */
        }
    }
    if (!up) { P->down[w] |= bit; if (was) P->held[w] |= bit; }
    unmask(p);
    return was;
}

static void publish(void) {
    u32 p = mask();
    S->done = J->pos; S->total = J->total; S->mdone = J->msgs; S->mtotal = J->msgtotal;
    SHOW(P->state); S->out = P->out;
    S->guard = J->guard;
    S->flags = (P->page == 1) | J->active << 1 | (J->port == 3 && J->go) << 2;
    if (P->state >= RX_OPEN) S->flags |= 8;                 /* RECEIVE: its own status block has the rest */
    unmask(p);
}
/* a job begins: from here on until it is over `active` is 1. `shown` = the name; the file's own is at JOBNAME or in the list */
NOINLINE static void accept(const char *shown) {
    u32 p = mask(), n = 0, last = J->last;
    for (volatile u32 *w = &J->total; w < (volatile u32 *)(J + 1); w++) *w = 0;
    J->last = last;
    J->pos = J->stop = J->clk = 0; J->go = J->extra = J->abort = 0; J->credit = J->guard = 0;
    J->active = 1;
    P->click = P->halt = P->turn = P->turn1 = 0; P->state = LOADING; P->infolder = 0; P->rev++;
    S->job++; S->err = 0;
    for (; n < 31 && shown[n]; n++) S->name[n] = shown[n];
    for (; n < 32; n++) S->name[n] = 0;
    publish();
    unmask(p);
}

/* ---- for a host's CALL (panel task). They answer at once; the job is our task's ---- */
u32 remote_send(u32 out) {
    u32 n = 0, r = 0, p;
    p = mask();                                             /* our task could be accepting a job of its own just now */
    for (; n < 63 && HOSTNAME[n]; n++) {
        char c = HOSTNAME[n];
        if (c < 32 || c > 126 || c == '/' || c == '\\' || c == ':') r = 0x84;
    }
    if (!n || n > 62) r = 0x84;
    if (J->active) r = 0x81;
    else if (!stopped()) r = 0x82;
    else if (TAKEN) r = 0x81;
    else if (P->page ? P->page != 1 || (P->state != LIST && P->state != RESULT && P->state < SAVED) || !on_page() || ST(0x2D5) : !can_open()) r = 0x83;
    else if (!r && out - 1 > 2) r = 0x85;
    if (!r) {
        P->out = out;
        if (!P->page) { P->ack = P->count = 0; P->opened = tick(); }
        P->page = 1; P->pass = 9;
        J->want = !P->task;                                 /* made at the next scan; no memory for it: the status says so */
        for (u32 i = 0; i <= n; i++) JOBNAME[i] = HOSTNAME[i];  /* n: its 0 */
        accept(JOBNAME);
    }
    unmask(p);
    return r;
}
#define SENDS (J->active && P->state < RX_OPEN)             /* its STOP must not throw a dump away */
u32 remote_stop(void) { if (!SENDS) return 0; P->halt = 1; return 1; }

/* ---- our task from here on ---- */
NOINLINE static void state(u32 s) { P->state = s; P->rev++; publish(); }
NOINLINE static void sleep(u32 n) {
    if (tick() - J->last > 10) J->last = tick();            /* after a slow card don't catch up with a rush of passes */
    delay_until(&J->last, n);
}
/* us until the next clock is made, or -1 while it is due and may not be out yet */
NOINLINE static int to_clock(void) {
    u32 c = R32(0x1000BF20), cnt = R32(0x40000024), arr = R32(0x4000002C);
    if (!(c & 3) && cnt < 1000) return -1;
    return (int)(arr - cnt) + (int)(c & 3) * (int)(arr + 1);
}
static int clock_out(void) { return (ST(0x1DC) || ST(0x1DD) || ST(0x1DE)) && ST(0x341) && !ST(0x1DA); }
static void quiet(void) {       /* before malloc and free, which hold the scheduler for some us: not when a clock is near */
    for (int n = 0; n < 40; n++) {
        sleep(1);
        if (!clock_out() || to_clock() > 2000) return;
    }
}

/* One card call at a time. The page byte says that the card is mounted; a host's CALL and we keep out of each other's. Core, which can
   break into us, must be waiting for its clock (somebody is in that semaphore's list) with no command for the card before it */
NOINLINE static int card(u32 fn, void *a, const void *b, u32 c, void *d) {
    for (int n = 0;; n++) {
        u32 p = mask(), free_ = !J->incall && R32(R32(0x1000C794) + 0x24) && !waits(TO_CARD);
        if (free_) J->io = 1;
        unmask(p);
        if (free_) break;
        if (n > 3000) return 100;
        sleep(1);
    }
    int r = on_page() ? ((u8 (*)(void *, const void *, u32, void *))F(fn))(a, b, c, d) : 9;
    J->io = 0;
    return r;
}
/* The Screen task has left stock's project list. And 70 ms for the panel task, in case a key broke into it: what it was doing is done */
static int card_free(void) {
    while (!P->ack || tick() - P->opened < 70) {
        if (P->halt) return STOPPED;
        if (tick() - P->opened > 1000) return BUSY;
        sleep(1);
    }
    return OK;
}
static char lower(char c) { return c >= 'A' && c <= 'Z' ? c + 32 : c; }
static int before(const char *a, const char *b, int n) {
    for (int i = 0; i < n; i++) {
        u8 x = lower(a[i]), y = lower(b[i]);
        if (x != y) return x < y;
        if (!x) break;
    }
    return 0;
}
/* the folder, sorted by name; of more than FILES the first ones */
NOINLINE static int folder(void) {
    int r = card_free(), n = 0, all = 0;
    if (r) return r;
    if (!P->list) {
        quiet();
        if (heap_left() < sizeof(struct Entry) * FILES + 24 + RESERVE) return NO_MEMORY;
        if (!(P->list = (struct Entry *)malloc(sizeof(struct Entry) * FILES))) return NO_MEMORY;
    }
    for (u32 i = 0; i < sizeof(struct Entry) * FILES / 4; i++) ((volatile u32 *)P->list)[i] = 0;
    r = card(F_OPENDIR, C->dir, "0:/SYX", 0, 0);
    for (int k = 0; !r; k++) {
        if (P->halt) return STOPPED;
        if ((k & 15) == 15) sleep(1);
        LFN[0] = 0; C->info.lfn = LFN; C->info.room = 256;
        r = card(F_READDIR, C->dir, &C->info, 0, 0);
        if (r || !C->info.sfn[0]) break;
        const char *s = LFN[0] ? LFN : C->info.sfn;
        int l = 0;
        while (s[l]) l++;
        if (C->info.attr & 0x18 || s[0] == '.' || l < 5 || s[l - 4] != '.' || lower(s[l - 3]) != 's' || lower(s[l - 2]) != 'y' || lower(s[l - 1]) != 'x') continue;
        struct Entry e, *t = P->list;
        for (int i = 0; i < 30; i++) e.name[i] = i < l ? s[i] : 0;
        e.name[30] = 0;
        for (int i = 0; i < 13; i++) e.sfn[i] = C->info.sfn[i];
        e.sfn[12] = 0; e.size = C->info.size;
        all++;
        int i = n < FILES ? n++ : before(e.name, t[FILES - 1].name, 31) ? FILES - 1 : -1;
        if (i < 0) continue;
        for (; i && before(e.name, t[i - 1].name, 31); i--) t[i] = t[i - 1];
        t[i] = e;
    }
    if (r) { P->arg = r; return r == 5 ? NO_FOLDER : r == 100 ? BUSY : CARD; }
    P->total = all;
    P->count = n;
    return n ? OK : NO_FILES;
}

static inline u8 at(u32 o) { return J->blk[o / BLOCK][o % BLOCK]; }
NOINLINE static int read_file(void) {
    u32 off = 0, k = 0;
    while (off < J->total) {
        if (P->halt) return STOPPED;
        if (!stopped()) return PLAYER;
        u32 n = J->total - off < 512 ? J->total - off : 512;
        J->got = 0;
        P->arg = card(F_READ, J->fil, J->blk[off / BLOCK] + off % BLOCK, n, &J->got);
        if (P->arg) return CARD;
        if (J->got != n) return CARD;
        off += n;
        if (!(++k & 7)) sleep(1);
    }
    return OK;
}
/* F0, bytes under 80, F7, and again: nothing else, nothing between. P->arg = where it isn't so */
NOINLINE static int check(void) {
    u32 in = 0, o = 0, m = 0;
    for (; o < J->total; o++) {
        u8 b = at(o);
        if (in ? b >= 0x80 && b != 0xF7 : b != 0xF0) break;
        if (b == 0xF0) in = 1;
        if (b == 0xF7) in = 0, m++;
    }
    P->arg = o;
    J->msgtotal = m;
    return o < J->total || in ? NOT_SYSEX : OK;
}
NOINLINE static int load(const char *name) {
    static const char dir[] = "0:/SYX/";
    int r = card_free(), i = 0;
    if (r) return r;
    if (P->out == 3 && !USB_UP) return NO_USB;
    for (; i < 7; i++) C->path[i] = dir[i];
    for (; i < 83 && *name; i++) C->path[i] = *name++;
    C->path[i] = 0;
    r = card(F_OPEN, J->fil, C->path, 1, 0);
    if (r) { P->arg = r; return r == 4 || r == 6 ? NO_FILE : r == 5 ? NO_FOLDER : r == 100 ? BUSY : CARD; }
    J->total = J->fil[3];
    if (!J->total) r = EMPTY;
    else if (J->total > LIMIT) r = TOO_LARGE;
    else {
        quiet();
        if (heap_left() < J->total + 20 * 8 + RESERVE) r = NO_MEMORY;
        for (u32 o = 0, k = 0; !r && o < J->total; o += BLOCK, k++) {
            if (k) quiet();
            u8 *b = malloc((J->total - o < BLOCK ? J->total - o : BLOCK) + 16);
            if (!b) r = NO_MEMORY;
            J->raw[k] = b;
            J->blk[k] = (u8 *)(((u32)b + 15) & ~15);
        }
        if (!r) { P->rev++; publish(); r = read_file(); }
    }
    card(F_CLOSE, J->fil, 0, 0, 0);
    return r ? r : check();
}

/* the pace, the guard and the watch over a job, once a tick. 0, or why it should end */
NOINLINE static int pass(void) {
    sleep(1);
    u32 g = 0;
    if (J->port == 3) { if (J->cr < 24 * 8) J->cr += 25; }          /* 3,125 bytes a second, in eighths */
    else if (J->port && J->credit < 32) { u32 p = mask(); J->credit += J->last & 7 ? 3 : 4; unmask(p); }
    if (J->port && ST(0x1DB + J->port) && ST(0x341) && !ST(0x1DA)) {
        g = UART_GUARD;
        if (J->port == 3) {                                         /* as long as this host has taken to fetch a packet, and 1 ms */
            u32 half = 2 * (R32(0x4000002C) + 1);
            g = 1000 * (J->busymax + 1);
            g = g < 2000 ? 2000 : g > 8000 ? 8000 : g;
            if (g > half) g = half;
            if (J->go && J->last - J->movedat > 100) g = 1000;     /* a host so slow that nothing of ours gets in: then not so careful */
        }
    }
    J->guard = g;
    publish();
    if (!stopped()) return PLAYER;
    return P->halt ? STOPPED : OK;
}
/* USB, once a tick: at most one packet. Clocks that found the endpoint busy go first, then up to 0.01 s of the file */
NOINLINE static int pump(void) {
    if (!USB_UP) return NO_USB;
    if (EP_BUSY) {
        if (++J->busy > 1000) return USB_STUCK;
        if (J->busy > J->busymax) J->busymax = J->busy;
        return OK;
    }
    J->busy = 0;
    if (!J->pend) {
        u32 n = 0, left = J->stop - J->pos, p = mask();
        while (J->clk && n < 16) { J->clk--; *(u32 *)(J->pkt + n) = 0xF80F; n += 4; }
        unmask(p);
        if (J->go && (!J->guard || to_clock() > J->guard) && (left ? J->cr >= 96 || (J->cr >= 24 && J->cr / 8 >= left) : J->extra)) {
            while (n < TX_PACKET && J->cr >= 24 && left) {
                u32 k = left > 3 ? 3 : left;
                *(u32 *)(J->pkt + n) = 0;
                for (u32 i = 0; i < k; i++) J->pkt[n + 1 + i] = at(J->pos + i);
                J->pkt[n] = left > 3 ? 4 : 4 + k;                   /* more to come, or the end in 1, 2, 3 bytes */
                J->pos += k; left -= k; J->cr -= 24; n += 4;
            }
            if (!left && J->extra) { *(u32 *)(J->pkt + n) = 0xF705; J->extra = 0; n += 4; }     /* STOP cut it at `pos` */
        }
        J->pend = n;
    }
    if (J->pend) {
        u32 p = mask();
        if (!EP_BUSY) {                                             /* else a clock of stock's got in just now: next time */
            ((void (*)(u32, u32))F(0x0806DD4A))(DEV, 0x81);         /* flush, forget the old "done", start: as `drain` does */
            R32(0x50000928) = 1;
            ((void (*)(u32, u32, const u8 *, u32))F(0x0806DBDE))(DEV, 0x81, J->pkt, J->pend);
            J->pend = 0;
        }
        unmask(p);
    }
    return OK;
}
/* has the last byte of the message left the unit? For a UART: the shift register is empty too */
static int gone(void) {
    if (J->pos != J->stop || J->extra) return 0;
    if (J->port == 3) return !J->pend && !EP_BUSY;
    return R16(J->port == 1 ? 0x40011400 : 0x40004800) >> 6 & 1;
}
static void kick(void) { BITBAND(J->port == 1 ? 0x4001140C : 0x4000480C, 7) = 1; }     /* TXEIE by one store: the UART's interrupt asks for a byte */
static int usb_quiet(void) {        /* nothing of stock's, and no answer of ours, on its way */
    u32 u = 0x1000F000;
    return !EP_BUSY && R32(0x10000524) == R32(0x10000528) && !J->clk && !J->pend && (R32(u + 0x20) != 0x50594D32 || R32(u + 0x24) == R32(u + 0x28));
}
/* What MIDI IN passes to this output (MIDI THRU, byte for byte): the status its next data bytes belong to, as stock's own reading of MIDI IN has it.
   0: not in that mode, no such status, or a SysEx message is on its way */
static u32 thru(void) {
    u32 s = R8(0x2002FED6);
    return J->port < 3 && ST(0x322 + J->port) == 1 && !R8(0x1000DF08) && s >= 0x80 && s < 0xF0 ? s | R8(0x2002FED7) : 0;
}
NOINLINE static int take_port(void) {
    u32 ring = P->out == 1 ? 0x1000DE98 : 0x1000DEBC, chan = P->out == 1 ? 0x1000DD90 : 0x1000DE14;
    for (int n = 0;; n++) {
        int r = pass();
        if (r) return r;
        if (P->out == 3 && !USB_UP) return NO_USB;
        u32 p = mask();
        if (P->out == 3 ? usb_quiet() : n > 100 || (R8(ring) == R8(ring + 1) && R8(chan) == R8(chan + 1))) {
            J->port = P->out;
            J->st = thru(); J->odd = R8(0x2002FED5) == 2; J->d1 = R8(0x2002FED8);      /* where MIDI IN is, for stray() */
        }
        unmask(p);
        if (J->port) return OK;
        if (n > 1000) return USB_STUCK;
    }
}
/* What stock wants to send on MIDI A or B during a job is thrown away here, by its interrupt (tx_next): 1 = the next byte is a clock that passes
   through (MIDI THRU), to be sent. Ends of notes and of the sustain pedal are noted, for repair() */
u32 stray(volatile u8 *ring) {
    u32 i = ring[0], end = ring[1];
    while (i != end) {
        u32 b = ring[3 + i];
        i = (i + 1) & 127;
        if (b == 0xF8) { ring[0] = i; return 1; }
        if (b > 0xF8) continue;
        if (b >= 0x80) { J->st = b < 0xF0 ? b : 0; J->odd = 0; continue; }
        if (!J->odd) { J->d1 = b; J->odd = 1; continue; }
        J->odd = 0;
        u32 k = J->st >> 4, bit = 1u << (J->st & 15);
        if (k == 8 || (k == 9 && !b)) J->off |= bit;
        if (k == 11 && J->d1 == 64 && b < 64) J->pedal |= bit;
    }
    ring[0] = end;
    return 0;
}
/* the same for stock's USB sends, whole messages, from any task or interrupt (usbput) */
void usb_stray(u32 st, u32 d1, u32 d2) {
    u32 p = mask(), k = st >> 4 & 15, bit = 1u << (st & 15);
    if (k == 8 || (k == 9 && !(d2 & 127))) J->off |= bit;
    if (k == 11 && (d1 & 127) == 64 && (d2 & 127) < 64) J->pedal |= bit;
    unmask(p);
}
/* The job is over: gives the port back. First, on every channel that lost the end of a note, all notes off (CC 123); of a pedal, pedal up (CC 64).
   Then the status of what passes through once more, since a SysEx message ends a running status; or an F7, which ends ours, so that nobody
   takes data bytes that follow for controllers. With nothing to make good and nothing passing through: nothing is sent */
NOINLINE static void repair(void) {
    u32 n = 0, k = 0, sent = 0, port = J->port;
    u8 m[3];
    J->stop = J->pos; J->go = port < 3;
    for (;;) {
        pass();
        u32 p = mask();
        int waiting = J->extra || J->pend || k;
        if (!waiting && !(J->off | J->pedal)) {
            u32 ring = port == 1 ? 0x1000DD90 : 0x1000DE14, s = thru();
            if (n > 400 || (port == 3 ? usb_quiet() : R8(ring) == R8(ring + 1) && !(s && R8(0x2002FED5) == 2))) {     /* 2: within a message */
                J->port = J->go = 0; J->clk = 0;
                if (!s && sent && port < 3) s = 0xF7;
                if (s) ((void (*)(u32))(port == 1 ? F(0x080704FC) : F(0x08070530)))(s);
                unmask(p);
                return;
            }
        }
        if (n++ > 400) J->off = J->pedal = k = J->extra = J->pend = 0;      /* (can't be: 32 messages need 100 ticks) */
        if (!waiting && (J->off | J->pedal)) {
            volatile u16 *w = J->pedal ? &J->pedal : &J->off;
            u32 c = 0;
            while (!(*w >> c & 1)) c++;
            *w &= ~(1u << c);
            m[0] = 0xB0 | c; m[1] = w == &J->pedal ? 64 : 123; m[2] = 0;
            k = 3; sent = 1;
        }
        unmask(p);
        int clear = !J->guard || to_clock() > J->guard;
        if (port == 3) {
            if (k && clear && !J->pend) { *(u32 *)J->pkt = 0x0B | m[0] << 8 | m[1] << 16; J->pend = 4; k = 0; }
            if (pump()) n = 400;
        } else {
            if (k && !J->extra) J->extra = LAST(m[3 - k--]);
            if (J->extra && clear) kick();
        }
    }
}
/* one message, until its last byte has gone. 0, or what ended the job */
NOINLINE static int message(void) {
    int r = 0, cut = 0;
    if (J->port == 3) for (int n = 0;; n++) {               /* answers to the host that were held go first, whole */
        u32 p = mask();
        if (usb_quiet()) { J->go = 1; J->stop = J->pos; }
        unmask(p);
        if (J->go) break;
        if ((r = pass()) || (r = pump())) return r;
        if (n > 1000) return USB_STUCK;
    }
    u32 e = J->pos;
    J->start = e;
    while (at(e++) != 0xF7) { }
    u32 p = mask();
    J->stop = e; J->go = 1;
    unmask(p);
    J->moved = e; J->movedat = J->last;
    for (;;) {
        r = pass();
        if (r && !J->abort) {
            J->abort = r;
            p = mask();
            if (J->pos != J->stop) {
                cut = J->pos != J->start;
                J->stop = J->pos;
                if (cut) J->extra = LAST(0xF7); else J->go = 0;
            }
            unmask(p);
            state(STOPPING);
        }
        if (J->port == 3) { if ((r = pump())) break; }
        else if (J->go && (!J->guard || to_clock() > J->guard)) kick();
        if (gone()) { r = 0; break; }
        if (J->pos != J->moved) { J->moved = J->pos; J->movedat = J->last; }
        else if (J->last - J->movedat > 1000) { r = STUCK; break; }
    }
    J->go = 0;
    if (r) return r;
    if (cut) return J->abort == STOPPED ? CUT : J->abort;
    if (J->pos != J->start) J->msgs++;
    return J->abort;
}
NOINLINE static void job(const char *name) {
    state(LOADING);
    int r = load(name);
    if (!r) r = take_port();
    while (!r) {
        state(SENDING);
        r = message();
        if (r) break;
        state(PAUSE);
        for (u32 t = J->last; !r && J->last - t < GAP;) { r = pass(); if (!r && J->port == 3) r = pump(); }
        if (J->pos >= J->total) break;
    }
    if (r == NO_USB || r == USB_STUCK || r == STUCK) {      /* nobody to say anything to */
        u32 p = mask();
        J->port = J->go = J->extra = 0; J->clk = 0;
        unmask(p);
    } else if (J->port) repair();
    for (int i = 0; i < 8; i++) if (J->raw[i]) {
        u8 *b = J->raw[i];
        J->raw[i] = J->blk[i] = 0;
        quiet();
        free(b);
    }
    if (r == STOPPED && J->msgtotal && J->msgs == J->msgtotal) r = OK;
    u32 p = mask();
    J->active = 0; J->guard = 0;
    P->click = P->halt = P->turn = P->turn1 = 0;
    S->err = r;
    state(RESULT);
    unmask(p);
}
NOINLINE static void close_page(void) {
    u32 p = mask();
    if (!J->active) { P->page = 2; P->count = 0; state(NONE); }     /* else a host's SEND came in just now */
    unmask(p);
}

void task(void *x) {
    J->last = tick();
    for (;;) {
        sleep(20);
        let_go();
        if (!P->page) {
            if (P->list) {
                struct Entry *l = 0;
                quiet();
                u32 p = mask();
                if (!P->page) { l = P->list; P->list = 0; }
                unmask(p);
                if (l) free(l);
            }
            continue;
        }
        if (P->page != 1) continue;
        if (P->state >= RX_OPEN) { receive(); continue; }
        if (J->active) { job(JOBNAME); continue; }
        if (P->state == FOLDER) {
            int r = folder();
            P->click = P->halt = P->turn = P->turn1 = P->sel = P->top = 0;
            if (r == STOPPED) close_page();
            else if (r) { P->count = 0; S->err = r; P->infolder = 1; state(RESULT); }
            else state(LIST);
            continue;
        }
        u32 p = mask();
        int lost = !on_page() || ST(0x2D5) || !stopped();       /* the card came out, the player runs: not our page's place any more */
        int c = P->click, h = P->halt, t = P->turn, o = P->turn1;
        P->click = P->halt = P->turn = P->turn1 = 0;
        unmask(p);
        if (P->state == RESULT) {
            if (lost && (c || h)) { P->shut = tick() | 1; close_page(); }   /* but the result stays until it has been seen */
            else if (P->count && (c || h)) state(LIST);
            else if (h) close_page();
            else if (c) { P->rev++; P->state = FOLDER; }
            continue;
        }
        if (P->state != LIST) continue;
        if (lost) { P->shut = tick() | 1; close_page(); continue; }
        if (t || o) {
            t += P->sel; o += P->out;
            P->sel = t < 0 ? 0 : t >= P->count ? P->count - 1 : t;
            P->out = o < 1 ? 1 : o > 3 ? 3 : o;
            if (P->sel < P->top) P->top = P->sel;
            if (P->sel >= P->top + ROWS) P->top = P->sel - ROWS + 1;
            state(LIST);
        }
        if (h) close_page();
        else if (c && TAKEN) P->click = 1;                          /* a dump still comes in: sending waits for its end */
        else if (c) {
            struct Entry *l = P->list + P->sel;
            p = mask();
            c = !J->active && stopped();                    /* (a Start may have come since `lost`: the next pass closes the page) */
            if (c) accept(l->name);
            unmask(p);
            if (c) job(l->sfn);
        }
    }
}

/* ---- the Screen task: instead of `bl 0x08076CDC`. Draws from memory only ---- */
static const char WORDS[] = "\0NO SYX FOLDER ON THE CARD\0NO SYX FILES\0CARD ERROR\0NO SUCH FILE\0TOO LARGE - LIMIT 120000\0NOT ENOUGH MEMORY\0FILE IS EMPTY\0"
    "NOT A SYSEX FILE\0USB NOT CONNECTED\0USB NOT READ - INCOMPLETE\0STOPPED\0STOPPED - INCOMPLETE\0PLAYER STARTED\0CARD BUSY\0OUTPUT STUCK - INCOMPLETE\0";
static const char STATES[] = "\0READING\0\0LOADING\0SENDING\0SENDING\0STOPPING\0";
static const char *word(const char *s, int n) { while (n--) while (*s++) { } return s; }
static char *put(char *p, const char *s) { while (*s) *p++ = *s++; *p = 0; return p; }
static char *num(char *p, u32 v) {
    u32 d = 1;
    while (v / d > 9) d *= 10;
    for (; d; d /= 10) *p++ = '0' + v / d % 10;
    *p = 0;
    return p;
}
static char *size(char *p, u32 v) { return v < 1000 ? num(p, v) : put(num(p, (v + 512) / 1024), "K"); }
/* a file's name: what the small font has no letter for would end the line there, or be a picture */
static void name(char *p, const char *s, u32 room) {
    char *b = p;
    for (; *s; s++) {
        char c = *s, l = lower(c);
        *p++ = (l >= 'a' && l <= 'z') || (c >= '0' && c <= '9') || c == ' ' || c == '.' || c == '_' || c == '#' ? c : '-';
    }
    *p = 0;
    while (width(b) > room) *--p = 0;
}
static void centre(const char *s, int y) { u32 w = width(s); small(s, w < 128 ? (128 - w) / 2 : 0, y); }
static void right(const char *s, int y) { small(s, 126 - width(s), y); }

NOINLINE static void draw_list(char *t) {
    for (int i = 0; i < ROWS && P->top + i < P->count; i++) {
        const struct Entry *e = P->list + P->top + i;
        int y = 10 + 9 * i;
        name(t, e->name, 98);
        small(t, 2, y);
        size(t, e->size);
        right(t, y);
        if (P->top + i == P->sel) invert(0, y - 1, 127, y + 7);
    }
    small("CLICK SEND   ENC1 OUT   STOP BACK", 1, 56);
}
NOINLINE static void draw_job(char *t) {
    char *q;
    u32 s = P->state, e = S->err, done = S->done, total = S->total, m = S->mdone, all = S->mtotal;
    if (P->infolder) done = 0; else { name(t, S->name, 126); centre(t, 11); }
    if (s == RESULT) {
        int cut = e == STOPPED || e == CUT;
        if (!P->infolder) big(!e ? "SENT" : cut ? "STOPPED" : done ? "CUT SHORT" : "NOT SENT", cut || (e && done) ? 32 : e ? 28 : 46, 19);
        q = put(t, word(WORDS, e));
        if (e == CARD && P->arg) num(put(q, " "), P->arg);
        if (e == PLAYER && done) put(q, " - INCOMPLETE");
        if (e) centre(t, 37);
        if (e == NOT_SYSEX) num(put(t, "AT BYTE "), P->arg);
        else if (e && !done) put(t, "NOTHING WAS SENT");
        else if (e) put(num(put(num(t, m), " OF "), all), " MSGS SENT WHOLE");
        else put(num(put(num(t, m), m == 1 ? " MSG   " : " MSGS   "), done), " BYTES");
        if (!P->infolder) centre(t, 46);
        centre(P->count ? "CLICK OR STOP: LIST" : "CLICK LIST   STOP BACK", 56);
        return;
    }
    big(word(STATES, s), 32, 19);
    if (s == LOADING) { if (total) { size(t, total); centre(t, 40); } }
    else if (total) {
        frame(8, 37, 120, 44);
        u32 w = done * 110 / total;
        if (w) invert(9, 38, 8 + w, 43);
        q = put(size(put(size(t, done), " OF "), total), "   MSG ");
        num(put(num(q, m < all ? m + 1 : m), " OF "), all);
        centre(t, 48);
    }
    centre("STOP CANCEL", 56);
}
NOINLINE static void hint(void) {
    volatile u8 *fb = (volatile u8 *)0x1000C7DC;            /* a column is 8 bytes; rows 34 to 41 */
    u32 ink = 0;
    if (ST(0x133) != 4 || ST(0x2D5)) return;
    for (u32 x = 0; x < 128; x++) ink |= (fb[x * 8 + 4] & 0xFC) | (fb[x * 8 + 5] & 3);
    if (ink) return;
    centre("PAD 1 SEND  2 RECEIVE SYSEX", 35);
    flush();
}
void draw(void) {
    char t[60];
    if (P->page == 2) {
        u32 p = mask();
        P->page = 0; P->state = SHOW(NONE); S->flags &= ~1;
        unmask(p);
        redraw();
    }
    if (P->page != 1) { stock_draw(); hint(); return; }
    P->ack = 1;
    u32 s = P->state, moving = s >= LOADING && s <= STOPPING;
    if (P->pass < 9) P->pass++;
    if (P->pass < 3 || (!moving && P->drawn == P->rev)) return;
    P->pass = 0;
    P->drawn = P->rev;
    clear();
    if (s >= RX_OPEN) { draw_receive(t); flush(); return; }
    if (s == LIST) num(put(num(put(t, "SEND SYSEX  "), P->sel + 1), " OF "), P->total); else put(t, "SEND SYSEX");
    small(t, 2, 0);
    right(P->out == 1 ? "OUT A" : P->out == 2 ? "OUT B" : "OUT USB", 0);
    invert(0, 0, 127, 7);
    if (s == LIST) draw_list(t);
    else if (s == FOLDER) big(word(STATES, FOLDER), 32, 19);
    else draw_job(t);
    flush();
}

enum { NOBODY, DIN, USB };                                              /* R->in */
enum { SHUT, DUMP, OWN };                                               /* R->open: in no message, in one of the dump, in a command for us (USB) */
enum { B_LOST = 1, B_FRAME = 2, B_CUT = 4, B_OPEN = 8, B_FULL = 16, B_LATE = 32, B_GONE = 64 };     /* why a dump is damaged */
enum { E_NONE, E_MEMORY, E_BUSY, E_NO_CARD, E_CARD, E_FULL, E_NAMES, E_DIFFERS, E_PLAYER };
enum { ASK_STOP = 1, ASK_SAVE, ASK_THROW };
enum { LEAST = 2048, HEAD = 20, QUIET = 500 };

struct RS {                             /* for the web page: 16 bytes in one PEEK, then the name */
    volatile u32 bytes, room; volatile u16 msgs; volatile u8 state, bad, err, in, count, asides;
    char name[14]; volatile u8 fr, left;    /* the file, or the one being written; FatFs's answer with E_CARD; 1: a .TMP is left on the card */
};
struct K { volatile u8 in, ask, open, sick; u32 seen, guard, since; }; /* the input chosen on the page; what a host asks for (open: to listen); a try failed on the card,
                                                                          which has not been mounted afresh since */
struct R {                              /* one listening; the interrupts write it. pyram0d-m6.s reads or writes the first two bytes */
    volatile u8 in, sr;                 /* whose bytes are ours; the UART's status with the last byte */
    volatile u8 store, open, begun, bad, over, n;   /* n: bytes in head */
    volatile u8 run, phase, d1, doubt, ate, mid, pad[2];     /* MIDI IN between messages: running status, 1 = d1 is waiting for the second data byte;
                                           mid: either input is in a message whose beginning we don't have */
    u8 head[HEAD];                      /* how the message begins: the whole of it when it is one of ours */
    volatile u32 pos, start, at;        /* bytes stored; where this message begins; when the last byte of a dump came */
    volatile u16 msgs, pedal;
    u32 notes[64];                      /* 16 channels x 128: the end of this note is not stock's business (any more) */
};
_Static_assert(sizeof(struct RS) == 32 && sizeof(struct R) <= 0x200 && sizeof(struct K) <= 32 && RESULT == 7 && __builtin_offsetof(struct R, sr) == 1 &&
               __builtin_offsetof(struct RS, state) == 10 && __builtin_offsetof(struct K, open) == 2, "memory map");
#define RS ((struct RS *)0x1000E400)
#define K ((struct K *)0x1000E420)
#define R ((struct R *)0x1000E440)
#define BUF ((u8 *)0x1000E800)              /* 256: what the card gives back */
#define USED ((u8 *)0x1000E900)             /* 128: the numbers that are taken */
#define U 0x1000F000                        /* pyram0d-m6.s's own memory: the parser of commands from USB; + 0x10 the one of MIDI IN */
extern void feed(u32 b, u32 port);
extern void ensure(void);
u32 remote_listen(u32 in), remote_listen_stop(void), remote_save(void), remote_throw(void);

/* ---- the interrupts of MIDI IN and USB: every byte that comes while the page listens ---- */
static void spoil(u32 why) { if (R->store) R->bad |= why; }

/* A message that came over USB, whole: is it for us? Under way, a dump is data, whatever is in it, but for these two, or the panel page and its STOP
   would be dead: a PEEK, which only reads; a CALL of an entry of the page, or of the key dispatcher while our page has all the keys */
static int ours(void) {
    const u8 *h = R->head;
    if (R->in != USB || h[1] != 0x7D) return 0;
    if (h[2] == 0x50) return R->n == 11;
    if (h[2] != 0x54 || R->n != 19) return 0;
    u32 a = (h[3] << 28 | h[4] << 21 | h[5] << 14 | h[6] << 7 | h[7]) & ~1;
    return a == ((u32)remote_listen & ~1) || a == ((u32)remote_listen_stop & ~1) || a == ((u32)remote_save & ~1) || a == ((u32)remote_throw & ~1) ||
           a == ((u32)remote_send & ~1) || a == ((u32)remote_stop & ~1) || (a == 0x0802C7E8 && P->page == 1);
}
static int command(void) { u32 op = R->head[2]; return R->head[1] == 0x7D && (op == 0x10 || op == 0x50 || op == 0x52 || op == 0x54); }
/* the rest of a message that began without us: a dump is under way */
static void late(void) { R->begun = 1; R->at = tick(); spoil(B_LATE); }
static void full(void) { R->over = 0; if (R->store) { R->bad |= B_FULL; R->store = 0; } }

/* one byte below F8. Kept from F0 to F7; what is outside is dropped */
NOINLINE static void sysex(u32 b) {
    if (R->open == OWN) {
        if (b != 0xF0) {
            feed(b, U);
            if (b >= 0x80) R->open = SHUT;
            return;
        }
        R->open = SHUT;
    }
    if (b == 0xF0) {
        if (R->open) { spoil(B_CUT); if (R->over) full(); }
        R->open = DUMP; R->n = R->over = R->mid = 0; R->start = R->pos;
    } else if (!R->open) {
        if (R->mid && (b < 0x80 || b == 0xF7)) late();
        if (b >= 0x80) R->mid = 0;
        return;
    } else if (b >= 0x80 && b != 0xF7) {
        spoil(B_CUT);
        R->open = SHUT;
        if (R->over) full();
        return;
    }
    u32 n = R->n;
    if (n < HEAD) { R->head[n] = b; R->n = ++n; } else n = HEAD + 1;
    if (R->store) {
        u32 o = R->pos;
        if (o < RS->room) { J->blk[o / BLOCK][o % BLOCK] = b; R->pos = o + 1; } else R->over = 1;
    }
    if (n == 3 && R->in == USB && !R->begun && command()) {     /* before the dump has begun our commands go on working, all four */
        R->pos = R->start; R->over = 0; R->open = OWN;
        for (u32 i = 0; i < 3; i++) feed(R->head[i], U);
        return;
    }
    if (b == 0xF7) {
        R->open = SHUT;
        if (ours()) {
            R->pos = R->start; R->over = 0; RS->asides++;
            for (u32 i = 0; i < n; i++) feed(R->head[i], U);
            return;
        }
        if (R->store && !R->over) R->msgs++;
    }
    if (n < 3 && b != 0xF7) return;
    R->begun = 1;
    if (R->in == DIN || !command()) R->at = tick();
    if (R->over && (b == 0xF7 || n >= HEAD || R->in == DIN)) full();    /* (one of ours, arriving when memory is full, must not count) */
}
/* Is this the end of a note, or of a pedal, that began before the page listened? Then stock must have it, or the note would sound for ever. Each once */
static u32 ended(u32 st, u32 d1, u32 d2) {
    u32 k = st >> 4 & 15, c = st & 15, bit = 1u << (d1 & 31), w = c * 4 + (d1 >> 5 & 3);
    if (k == 8 || k == 9) {
        u32 was = R->notes[w] & bit;
        R->notes[w] |= bit;
        return !was && (k == 8 || !d2);
    }
    if (k == 11 && d1 == 64) {
        u32 was = R->pedal >> c & 1;
        R->pedal |= 1u << c;
        return !was && d2 < 64;
    }
    return 0;
}
#define put_a(b) ((void (*)(u32))F(0x080704FC))(b)
#define put_b(b) ((void (*)(u32))F(0x08070530))(b)
#define stock_in(b) ((void (*)(u32))F(0x0806F08C))(b)
static void to_stock(u32 b) {               /* as stock's interrupt does with a byte of no SysEx (0x0807038A): MIDI THRU to B, to A, then its own reading */
    if (ST(0x324) == 1) put_b(b);
    if (ST(0x323) == 1) put_a(b);
    stock_in(b);
}
/* a byte from MIDI IN (veneer). 1: stock must have it */
u32 din_in(u32 b) {
    u32 e = R->sr & 14;                                         /* 8 a byte was lost before this one, 4 noise, 2 no stop bit */
    if (e & 8) spoil(B_LOST);
    if (e & 6) { if (R->open || R->pos) spoil(B_FRAME); else R->doubt = 1; }    /* before a dump has begun: a lead being plugged in, or its F0 */
    if (b >= 0xF8) return b == 0xF8;
    R->ate = 1;
    if (R8(0x1000DF08)) {                                       /* stock was passing a SysEx message through when the page began to listen: its rest is stock's */
        if (b != 0xF0) { if (b < 0x80 || b == 0xF7) late(); return 1; }
        R8(0x1000DF08) = 0;
    }
    if (R->doubt && !(e & 6)) { if (b < 0x80 && !R->open && !R->run) spoil(B_FRAME); R->doubt = 0; }
    sysex(b);
    if (b >= 0x80) { R->run = b < 0xF0 ? b : 0; R->phase = 0; }
    else if (R->run) {
        u32 st = R->run, one = (st & 0xE0) == 0xC0;
        if (!one && !R->phase) { R->d1 = b; R->phase = 1; }
        else if (!one) {
            R->phase = 0;
            if (ended(st, R->d1, b)) { to_stock(st); to_stock(R->d1); to_stock(b); }
        }
    }
    return 0;
}
/* an event from USB (usb_veneer), as stock counts them: h & 15 says what it is. 1: stock must have it */
u32 usb_in(u32 h, u32 a, u32 b, u32 c) {
    u32 k = h & 15;
    if ((k == 5 || k == 15) && a >= 0xF8) return a == 0xF8;
    if (k >= 8 && k < 15) { sysex(a | 0x80); return ended(a, b & 127, c & 127); }
    u32 o = R->pos, at = o % BLOCK;
    if (k == 4 && R->open == DUMP && R->n == HEAD && R->store && (a | b | c) < 0x80 && at < BLOCK - 3 && o + 3 <= RS->room) {
        u8 *p = J->blk[o / BLOCK] + at;                         /* the middle of a long message, quickly: sixteen of these come in one interrupt */
        p[0] = a; p[1] = b; p[2] = c;
        R->pos = o + 3;
        if (!command()) R->at = tick();
        return 0;
    }
    u32 n = k == 4 || k == 7 ? 3 : k == 6 ? 2 : 1;
    if (!R->open && k >= 4 && k <= 7 && (a < 0x80 || a == 0xF7)) {      /* a message's rest: of one that was cut (known already), or that began before us */
        if (R->bad) R->at = tick(); else late();
    }
    if (a < 0xF8) sysex(a);
    if (n > 1 && b < 0xF8) sysex(b);
    if (n > 2 && c < 0xF8) sysex(c);
    return 0;
}

/* ---- whose bytes are ours. From our task ---- */
/* Gives the input back. MIDI IN: stock must read on as if it had seen what we took: the running status, and a first data byte that waits. In the middle
   of a SysEx message: its rest is nothing (0x0806F08C takes data for nothing after an F0). An output in MIDI THRU gets that status too */
static void ungate(void) {
    u32 p = mask();
    if (R->in == DIN && R->ate && !R8(0x1000DF08)) {
        u32 s = R->run;
        for (u32 o = 0; o < 2; o++) if (ST(0x323 + o) == 1) {
            void (*put_)(u32) = (void (*)(u32))(o ? F(0x08070530) : F(0x080704FC));
            put_(s ? s : 0xF7);
            if (s && R->phase) put_(R->d1);
        }
        R8(0x2002FED6) = s ? s & 0xF0 : 0xF0; R8(0x2002FED7) = s & 15; R8(0x2002FED8) = R->d1;
        R8(0x2002FED5) = !s ? 0xFF : R->phase ? 2 : 0;
    }
    R->in = NOBODY; R->store = 0;
    unmask(p);
}
/* Begins to listen. An input that is still ours, since a dump goes on coming, stays shut all the while: whoever is in the middle of a dump stays there
   (begun, at), and with him what MIDI IN and the held notes have come to. Another input, or one that was given back: from the beginning */
static void gate(u32 in) {
    if (R->in != in) {
        ungate();
        for (u32 *w = (u32 *)R; w < (u32 *)(R + 1); w++) *w = 0;
    }
    RS->asides = 0;
    u32 p = mask();
    if (R->in == in) {
        if (R->open == DUMP) { R->open = SHUT; R->mid = 1; }
        R->pos = R->start = R->msgs = R->bad = R->over = R->n = R->doubt = 0;
        R->store = 1;
        unmask(p);
        return;
    }
    ensure();
    if (in == DIN) {
        R->mid = R8(0x2002FED6) == 0xF0 && R8(0x2002FED5) == 0xFF;      /* stock's reader, or ungate() before now, was in a SysEx message */
        u32 s = R8(0x2002FED6), t = R8(0x2002FED5);
        if (s >= 0x80 && s < 0xF0) { R->run = s | R8(0x2002FED7); R->phase = t == 2; R->d1 = R8(0x2002FED8); }
        R8(U + 0x12) = 0;                                       /* our own reader of MIDI IN stands still meanwhile */
    } else if (R8(U + 2)) R->open = OWN;                        /* a command's end is still to come */
    R->store = 1;
    R->in = in;
    unmask(p);
}
/* After it: the rest of a dump that still comes is kept out until half a second without it, 10 s at most, so that nothing in it is taken for a command */
static int noisy(void) { u32 a = R->at; return a && tick() - a <= QUIET; }       /* (first when, then now: a byte may come between the two) */
static void let_go(void) {
    if (K->open) {                                              /* a host asked; whatever the page was just doing, this is what it does now */
        u32 p = mask();
        K->open = 0;
        if (P->page == 1 && !J->active) P->state = RX_OPEN;
        unmask(p);
    }
    if (!R->in || (P->page == 1 && P->state >= RX_OPEN && P->state <= SAVING)) return;
    u32 p = mask();
    if (!noisy() || tick() - K->since > 10000) ungate();
    unmask(p);
}

/* Is a question of the web page's half in? A packet of USB's can end in the middle of one: its end is a moment away, and then it is no part of the dump */
static int half(void) {
    const u8 *h = R->head;
    return R->in == USB && R->open == DUMP && R->n < HEAD && (R->n < 2 || h[1] == 0x7D) && (R->n < 3 || h[2] == 0x50 || h[2] == 0x54);
}
static void rest(void) { for (int n = 0; n < 3 && half(); n++) sleep(20); }

static void rx_publish(void) {
    u32 p = mask();
    RS->bytes = R->pos; RS->msgs = R->msgs; RS->bad = R->bad; RS->in = K->in; RS->state = P->state;
    unmask(p);
}
static void rx_state(u32 s) { P->click = P->halt = P->turn = P->turn1 = 0; K->ask = 0; K->since = tick(); P->state = s; rx_publish(); state(s); }

/* ---- memory: all of it before the first byte, so that the interrupts only store ---- */
static void rx_free(void) {
    u32 p = mask();
    R->store = 0; RS->room = 0;
    unmask(p);
    for (int i = 0; i < 8; i++) if (J->raw[i]) {
        u8 *b = J->raw[i];
        J->raw[i] = J->blk[i] = 0;
        quiet();
        free(b);
    }
}
static int memory(void) {
    u32 got = 0;
    if (P->list) { void *l = P->list; P->list = 0; P->count = 0; quiet(); free(l); }
    for (int k = 0; k < 8 && got < LIMIT; k++) {
        quiet();
        u32 left = heap_left(), n = LIMIT - got < BLOCK ? LIMIT - got : BLOCK;
        if (left < RESERVE + LEAST + 64) break;
        if (n > left - RESERVE - 64) n = (left - RESERVE - 64) & ~511;
        u8 *b;
        while (!(b = malloc(n + 16)) && n >= 2 * LEAST) { n = n / 2 & ~511; quiet(); }
        if (!b) break;
        J->raw[k] = b;
        J->blk[k] = (u8 *)(((u32)b + 15) & ~15);
        got += n;
        if (n < BLOCK) break;                                   /* a shorter block can only be the last */
    }
    if (got < LEAST) { rx_free(); return E_MEMORY; }
    RS->room = got;
    return E_NONE;
}

/* ---- the card ---- */
static char *say(char *p, const char *s) { while (*s) *p++ = *s++; *p = 0; return p; }
static void path(const char *dir, const char *ext) {            /* C->path = dir + DUMPnnn, as RS->name has it, + ext */
    char *q = say(C->path, dir);
    for (int i = 0; i < 7; i++) *q++ = RS->name[i];
    say(q, ext);
}
static int fat(int r) { RS->fr = r; return !r ? E_NONE : r == 7 ? E_FULL : r == 100 ? E_BUSY : E_CARD; }

/* The page byte is 4 while the card is mounted. It isn't any more when the card has been out; and after a sector that failed it is better mounted afresh.
   Mounting is stock's: its idle task does it when asked by these two flags, as a key of the panel asks (0x08028730, 0x08068E98) */
static int mounted(void) {
    if (ST(0x133) == 4 && K->sick) R8(0x2002FAAA) = 1;
    for (int n = 0; ST(0x133); n++) {                           /* another page (remote control by CC): asked once, stock closes it */
        if (ST(0x133) == 4 && !K->sick && !R8(0x2002FAAA)) return E_NONE;
        if (n > 150) return E_BUSY;
        if (ST(0x133) != 4 && !(n & 31)) R8(0x2002FAA9) = 1;
        sleep(20);
    }
    if (((u8 (*)(void))F(0x0805CA10))() != 1) return E_NO_CARD;
    R8(0x2002FAA9) = 1;
    for (int n = 0; n < 400; n++) {
        sleep(20);
        if (on_page()) { K->sick = 0; return E_NONE; }
    }
    K->sick = 1;
    return E_NO_CARD;
}
/* The page is left after a try that failed: stock's SAVE must not go on with what FatFs then had in memory. Unmounted by stock's idle task, which closes
   SAVE/LOAD with it, before a key can reach stock again; the next opening mounts afresh */
static void unmounted(void) {
    if (!K->sick) return;
    if (ST(0x133) == 4) R8(0x2002FAAA) = 1;
    for (int n = 0; n < 150 && (ST(0x133) == 4 || R8(0x2002FAAA)); n++) sleep(20);
    K->sick = 0;
}
static void taken(const char *s) {
    u32 a = s[4] - '0', b = s[5] - '0', c = s[6] - '0';
    if (before(s, "DUMP", 4) || before("DUMP", s, 4) || a > 9 || b > 9 || c > 9 || (s[7] && s[7] != '.')) return;
    a = a * 100 + b * 10 + c;
    USED[a >> 3] |= 1 << (a & 7);
}
/* the lowest number that no DUMPnnn has, whatever its ending, into RS->name. Makes the folder if there is none */
static int number(void) {
    for (int i = 0; i < 128; i++) USED[i] = 0;
    int r = card(F_OPENDIR, C->dir, "0:/SYX", 0, 0);
    if (r == 5) {
        r = card(0x0806BB88, (void *)"0:/SYX", 0, 0, 0);
        if (!r) r = card(F_OPENDIR, C->dir, "0:/SYX", 0, 0);
    }
    for (int k = 0; !r; k++) {
        if ((k & 15) == 15) sleep(1);
        LFN[0] = 0; C->info.lfn = LFN; C->info.room = 256;
        r = card(F_READDIR, C->dir, &C->info, 0, 0);
        if (r || !C->info.sfn[0]) break;
        taken(C->info.sfn);
        taken(LFN);                                             /* a computer gives "dump001.syx" the short name DUMP00~1.SYX, and FatFs finds it under both */
    }
    if (r) return fat(r);
    u32 n = 1;
    while (n < 1000 && USED[n >> 3] >> (n & 7) & 1) n++;
    if (n > 999) return E_NAMES;
    char *q = say(RS->name, "DUMP");
    *q++ = '0' + n / 100; *q++ = '0' + n / 10 % 10; *q++ = '0' + n % 10; *q = 0;
    return E_NONE;
}
static int write_all(u32 total) {
    for (u32 o = 0, k = 0; o < total; o += 512) {
        u32 n = total - o < 512 ? total - o : 512, r;
        J->got = 0;
        r = card(0x0806B5C0, J->fil, J->blk[o / BLOCK] + o % BLOCK, n, &J->got);
        if (r) return fat(r);
        if (J->got != n) return E_FULL;
        if (!(++k & 7)) sleep(1);
    }
    return E_NONE;
}
static int read_back(u32 total) {
    int r = card(F_OPEN, J->fil, C->path, 1, 0);
    if (r) return fat(r);
    if (J->fil[3] != total) return E_DIFFERS;
    for (u32 o = 0, k = 0; o < total; o += 256) {               /* 256: through FatFs's own sector; the card's DMA can't write to our memory */
        u32 n = total - o < 256 ? total - o : 256;
        J->got = 0;
        r = card(F_READ, J->fil, BUF, n, &J->got);
        if (r) return fat(r);
        if (J->got != n) return E_DIFFERS;
        for (u32 i = 0; i < n; i++) if (BUF[i] != at(o + i)) return E_DIFFERS;
        if (!(++k & 15)) sleep(1);
    }
    return fat(card(F_CLOSE, J->fil, 0, 0, 0));
}
/* unlink the .TMP: ours, made just now, for number() has just seen that nobody has this name */
static void tidy(void) { int r = card(0x0806BACC, C->path, 0, 0, 0); RS->left = r && r != 4; }
/* A new name, first with the ending .TMP; whole and read back the same, it gets its own. Never over a file that is there: FatFs refuses that both times */
NOINLINE static int save(void) {
    static const char dir[] = "0:/SYX/", tmp[] = ".TMP";
    u32 total = R->pos;
    RS->fr = RS->left = 0; RS->name[0] = 0;
    if (!stopped()) return E_PLAYER;
    int r = mounted();
    if (r) return r;
    P->halt = 0;
    if (card_free()) return E_BUSY;
    if ((r = number())) return r;
    R8(U + 0x3A) = 0;                                           /* set by card_wait: some sector failed. FatFs itself says nothing when the FAT's second copy does */
    path(dir, tmp);
    r = card(F_OPEN, J->fil, C->path, 6, 0);                    /* 4 new only, 2 write */
    if (r) { if (r != 8) tidy(); return fat(r); }
    r = write_all(total);
    if (J->fil[4] + 1 < 3) J->fil[4] = 0;                       /* FatFs keeps create_chain's -1 or 1, "failed", as the first cluster, and would write it down */
    int fr = RS->fr, c = fat(card(F_CLOSE, J->fil, 0, 0, 0));   /* also after a failure: what the card has must agree with itself */
    if (r) RS->fr = fr; else r = c;
    if (!r) r = read_back(total);
    if (!r && R8(U + 0x3A)) r = fat(1);
    if (r) {
        tidy();
        return r;
    }
    char to[20];
    char *q = say(say(to, "/SYX/"), RS->name);
    say(q, R->bad ? ".BAD" : ".SYX");
    r = card(0x0806BCE8, C->path, to, 0, 0);                    /* rename: the new name without "0:" */
    if (!r && R8(U + 0x3A)) r = 1;
    if (r) {                                                    /* stopped half-way both names may stand for the one file, whole: then hands off */
        if (r == 8) tidy(); else RS->left = 1;
        return fat(r);
    }
    say(RS->name + 7, R->bad ? ".BAD" : ".SYX");
    return E_NONE;
}

/* ---- the page ---- */
static void rx_fail(u32 e) { RS->err = e; J->active = 0; rx_state(RX_FAIL); }
static void rx_nomem(void) { rx_fail(E_MEMORY); }               /* (panel task: not even room for our task) */

/* one pass of our task while the page is up */
NOINLINE static void receive(void) {
    u32 p = mask(), s = P->state, ask = K->ask;
    int lost = !on_page() || ST(0x2D5) || !stopped(), c = P->click, h = P->halt, t = P->turn1;
    P->click = P->halt = P->turn = P->turn1 = 0; K->ask = 0;
    if (s == RX_OPEN && !lost) J->active = 1;                   /* from here to its end Start and Stop from outside are nobody's (realtime_in) */
    unmask(p);
    if (s >= SAVED) {
        if (lost && (c || h)) { P->shut = tick() | 1; close_page(); }
        else if (h) close_page();
        else if (c) rx_state(RX_OPEN);
        return;
    }
    if (s == RX_OPEN) {
        if (lost) { P->shut = tick() | 1; close_page(); return; }
        RS->err = RS->fr = RS->left = 0; RS->name[0] = 0;
        p = mask();                                             /* an input that is still ours goes on being ours: a dump is still coming (let_go) */
        R->store = 0; R->pos = R->start = R->msgs = R->bad = 0;
        unmask(p);
        int e = memory();
        if (e) { rx_fail(e); return; }
        RS->count++;
        rest();
        gate(K->in);
        rx_state(LISTEN);
        return;
    }
    if (s == LISTEN) {
        if (t && !R->pos && !noisy()) {
            u32 in = t > 0 ? USB : DIN;
            if (in != K->in) { K->in = in; gate(in); P->rev++; }
        }
        if (h || ask == ASK_STOP) rest();
        p = mask();
        if (!R->pos && !R->open && !noisy()) R->begun = 0;      /* the dump before this one is over: our commands work again until the next begins */
        if (R->in == USB && !USB_UP && R->pos) spoil(B_GONE);
        u32 end = (h || ask == ASK_STOP) ? 1 : !R->store ? 2 : 0;
        if (end) { if (R->open == DUMP) spoil(B_OPEN); R->store = 0; }
        unmask(p);
        if (end && !R->pos) { K->since = tick(); rx_free(); J->active = 0; close_page(); return; }
        if (end) {
            rx_state(GOT);
            K->guard = end == 1 ? 600 : 2000;                   /* a second STOP, pressed for the first, must not throw the dump away */
            return;
        }
        p = R->pos + (R->bad << 24) + (USB_UP << 23);
        if (p != K->seen) { K->seen = p; P->rev++; }
        rx_publish();
        publish();
        return;
    }
    if (c || ask == ASK_SAVE) {                                 /* GOT */
        rx_state(SAVING);
        sleep(130);                                             /* so that the Screen task, which has no turn while we wait for the card, can say so */
        u32 e = save();
        RS->err = e;
        if (!e) { rx_free(); J->active = 0; rx_state(SAVED); return; }
        if (e == E_CARD || e == E_DIFFERS) K->sick = 1;
        rx_state(GOT);
        K->guard = 600;
    } else if (ask == ASK_THROW || (h && tick() - K->since > K->guard)) {
        unmounted();
        K->since = tick(); rx_free(); J->active = 0; close_page();
    }
}

/* ---- for a host's CALL (panel task). They only set flags ---- */
u32 remote_listen(u32 in) {
    u32 r = 0, p = mask();
    if (J->active) r = 0x81;
    else if (!stopped()) r = 0x82;
    else if (P->page ? P->page != 1 || (P->state != LIST && P->state != RESULT && P->state < SAVED) || !on_page() || ST(0x2D5) : !can_open()) r = 0x83;
    else if (in != DIN && in != USB) r = 0x85;
    else if (R->in && R->in != in) r = 0x81;                    /* a dump still comes at the other one */
    else {
        K->in = in; K->ask = 0; K->open = 1;
        if (!P->page) { P->ack = P->count = 0; P->opened = tick(); }
        P->click = P->halt = P->turn = P->turn1 = 0;
        P->page = 1; P->pass = 9; P->rev++; P->state = SHOW(RX_OPEN);
        J->want = !P->task;
    }
    unmask(p);
    return r;
}
static u32 asked(u32 s, u32 what) { if (P->page != 1 || P->state != s) return 0; K->ask = what; return 1; }
u32 remote_listen_stop(void) { return asked(LISTEN, ASK_STOP); }
u32 remote_save(void) { return asked(GOT, ASK_SAVE); }
u32 remote_throw(void) { return asked(GOT, ASK_THROW); }

/* ---- the Screen task ---- */
static const char BAD[] = "\0A BYTE WAS LOST\0A BYTE CAME IN DAMAGED\0A MESSAGE WAS CUT OFF\0THE LAST MESSAGE HAS NO END\0MEMORY FULL - THE REST IS LOST\0IT BEGAN BEFORE WE LISTENED\0USB WENT OFF\0";
static const char WHY[] = "\0NOT ENOUGH MEMORY\0CARD BUSY\0NO CARD\0CARD ERROR\0CARD FULL\0DUMP001 TO 999 ARE ALL TAKEN\0NOT ON THE CARD AS IT CAME IN\0PLAYER RUNS\0";
static void title(const char *s, int y) { int x = 128, n = 0; for (; s[n]; n++) x -= s[n] == 'I' ? 3 : 9; big(s, x / 2, y); }     /* the big font: 9 wide, I 3 */
static void draw_receive(char *t) {
    u32 s = P->state, bad = RS->bad, e = RS->err, i = 0;
    char *q;
    small("RECEIVE SYSEX", 2, 0);
    right(K->in == USB ? "USB IN" : "MIDI IN", 0);
    invert(0, 0, 127, 7);
    if (bad) while (!(bad >> i & 1)) i++;
    const char *why = bad ? word(BAD, i + 1) : "";
    q = num(t, RS->msgs);
    put(num(put(q, RS->msgs == 1 ? " MSG   " : " MSGS   "), RS->bytes), " BYTES");
    if (s == LISTEN && !RS->bytes) {
        title("WAITING", 19);
        centre(K->in == USB && !USB_UP ? "USB NOT CONNECTED" : bad ? why : "NOW START THE DUMP", 37);
        centre("ENC1 INPUT   STOP BACK", 56);
        return;
    }
    if (s == RX_OPEN) return;
    if (s == RX_FAIL) {
        title("SORRY", 19);
        centre(word(WHY, e), 37);
        centre("CLICK AGAIN   STOP BACK", 56);
        return;
    }
    centre(t, 11);
    title(s == LISTEN ? "RECEIVING" : s == SAVING ? "SAVING" : s == SAVED ? "SAVED" : e ? "NOT SAVED" : bad ? "DAMAGED" : "RECEIVED", 19);
    if (s == LISTEN) {
        if (bad) centre(why, 37);
        centre(bad ? "DAMAGED - WILL END IN .BAD" : "", 46);
        centre("STOP WHEN THE DUMP IS OVER", 56);
    } else if (s == GOT) {
        q = put(t, e ? word(WHY, e) : why);
        if (e == E_CARD) num(put(q, " "), RS->fr);
        centre(t, 37);
        if (e && RS->left) put(put(t, RS->name), ".TMP IS LEFT ON THE CARD");
        else put(t, bad ? "WILL END IN .BAD" : e ? "THE DUMP IS STILL IN MEMORY" : "");
        centre(t, 46);
        centre("CLICK SAVE   STOP THROW AWAY", 56);
    } else if (s == SAVED) {
        centre(RS->name, 37);
        if (bad) centre(why, 46);
        centre("CLICK AGAIN   STOP BACK", 56);
    }
}
