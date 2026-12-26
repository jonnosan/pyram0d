@ PyraOS 4.03-M6 (ARM Thumb-2, Cortex-M4), the assembler half: a SysEx monitor (PEEK, POKE, CALL) and two tees (KEY_DUP, SD_DUP), over USB and
@ MIDI IN; the mended card driver; and the hooks that let the C half (pyram0d-m6.c) send a .syx file from the card and catch a dump.
@ No literal pools. build.py links both, this file first: `veneer` at 0x0809B000, offset 0. Stock = Squarp's own code.
@
@ Hooks, each displacing one place of 4 bytes and returning after it (build.py lists every place):
@   veneer          <- 0x0807037C  DIN RX ISR (vector_55)
@   usb_veneer      <- 0x0806EFB0  USB OUT endpoint callback (from vector_83), per accepted USB-MIDI event
@   scanner_veneer  <- 0x0801AAD0  panel scan, IHM_Loop task, every 2 ms: runs CALLs, sends queued USB replies, makes the C half's task
@   keydup_veneer   <- 0x0802C7E8  key dispatch: KEY_DUP, and key_hook (C) says whether stock may see the key
@   sddup_veneer    <- 0x0806B5C0  f_write (SD_DUP)
@   txa, txb        <- 0x08070498, 0x080703DA  what MIDI A and B send next
@   usbput, usbflush <- 0x08022FF0, 0x08023088  stock's USB sends, while a file goes out over USB
@   realtime_in     <- 0x0806FDA8  Start, Continue, Stop from outside
@ and calls of stock's that come here instead:
@   song_position_in <- 0x0806F272
@   draw, boot_init (C) <- 0x0801C538, 0x0802B618
@   rx_read         <- 0x08070378  reading the byte that came at MIDI IN
@   window_read     <- 0x0806A144  reading a sector of a folder or of the card's table
@   card_wait       <- 0x0805CACE (sector read), 0x0805CB30 (write): the wait for the card, with an end
@   save_checked    <- the four calls of SAVE: a sector that failed on the way makes it a failed SAVE
@   load_checked    <- the two jumps to LOAD from the panel (not the one at start-up): says so when a sector failed on the way
@ Two changes of data: the sector's byte address keeps its upper half (stock wraps at 4 GB).
@ A CALL is held back while our task is inside a card call; drain and fopen keep our answers out of a file that goes out over USB (or MIDI A).
@
@ Each port (USB, DIN) has its own parser state and its own flags, so a frame on one
@ can't disturb the other, and a reply goes to the port the request came from (DIN replies leave on MIDI A).
@ Real-time bytes inside a frame are skipped; any other status byte aborts it; PEEK
@ and CALL run only when complete; POKE stops at its stated length.
@
@ USB output: whole frames go into a queue of USB-MIDI events (a frame that does not fit is dropped whole). The
@ scanner sends up to 60 bytes, whole frames where they fit, when EP1 IN is idle (or stuck for 0.2 s). A stock send
@ during our transfer discards ours, as it does its own: hosts must time out and ask again (but not repeat a CALL
@ blindly). SD_DUP is a sample of a save, not a backup: text files are written a byte at a time and fill the queue.
@
@ RAM: 0x1000F000-0x1000F31F (CCM), above everything stock 4.03 loads an address for. U = 0x1000F000:
@   +00 USB port, +10 DIN port: [1] flags [2] st [3] cnt [4] slot A [8] slot B [12] slot C
@   +20 magic  +24 head  +28 tail  +2C saved PRIMASK  +30 pkcnt.b +31 drop.b +32 drops.h  +34 packet bytes  +38 busy scans.b
@   +3A a sector failed since SAVE or LOAD began.b  +3B the last SAVE failed so.b
@   +10 (the DIN port's byte 0) the frame now being made is thrown away.b
@   +40 transmit buffer (64)   +100 event queue (128 x 4)
@   +300 USB, +310 DIN pending CALL: [0] waiting.b [4] target [8] arg0 [12] arg1
@ st: 0 idle | 1 got F0 | 2 got 7D | 0x10 0x50 0x52 0x54 the op | 0x53 POKE data

    .syntax unified
    .cpu cortex-m4
    .thumb
    .text
    .global veneer
    .global usb_veneer
    .global scanner_veneer
    .global keydup_veneer
    .global sddup_veneer

    .macro LDU reg
    movw    \reg, #0xF000
    movt    \reg, #0x1000
    .endm
    .macro LDJ reg                       @ struct J of pyram0d-m6.c; the offsets used here are checked there
    movw    \reg, #0xF3A0
    movt    \reg, #0x1000
    .endm
    .equ    J_PORT, 0                    @ 0 none, 1 A, 2 B, 3 USB: who the file goes to
    .equ    J_GO, 1                      @ 1: a message is under way
    .equ    J_EXTRA, 2                   @ a last byte once pos == stop, all its bits turned over; 0: none
    .equ    J_ACTIVE, 3                  @ 1: a job runs (from loading on)
    .equ    J_POS, 4
    .equ    J_STOP, 8
    .equ    J_GUARD, 12                  @ us before the next clock in which nothing of ours starts; 0: no clock goes out
    .equ    J_CREDIT, 14                 @ bytes A or B may still take: the task gives out 3,125 a second
    .equ    J_BLK, 16
    .equ    J_CLK, 48                    @ clocks that wait for the USB endpoint
    .equ    J_IO, 52                     @ 1: our task is inside a card call
    .equ    J_INCALL, 53                 @ 1: the panel task is inside a host's CALL
    .equ    J_WANT, 54                   @ 1: make the task
    .global feed
    .global ensure
    .macro LDR6 reg                      @ struct R of pyram0d-m6.c; its first byte: whose bytes the page takes, 0 none, 1 MIDI IN, 2 USB
    movw    \reg, #0xE440
    movt    \reg, #0x1000
    .endm
    .macro GOTO reg, hi, lo              @ lo has the thumb bit set
    movw    \reg, #\lo
    movt    \reg, #\hi
    bx      \reg
    .endm
    .macro EMITI byte
    movs    r0, #\byte
    bl      emit
    .endm

@ ---- DIN RX (r0 = byte; r4 live) ----
    .thumb_func
veneer:
    uxtb    r0, r0                 @ displaced #1
    push    {r0, lr}               @ these four bytes are what a host's `ping` looks for
    b       v_go
    .ascii  "4.03-M6\0"
    .short  0
    .ascii  "JTX5"                 @ 0x0809B010: for the web page: status block, name buffer, SEND, STOP, layout
    .word   0x1000F320, 0x1000F360
    .word   remote_send, remote_stop
    .byte   2, 0, 0, 0             @ layout 2: as 1, and what follows it
    .word   0x1000E400             @ 0x0809B028: receiving's own status; then its entries
    .word   remote_listen, remote_listen_stop, remote_save, remote_throw
v_go:                              @ 0x0809B03C
    LDR6    r1
    ldrb    r1, [r1]
    cmp     r1, #1                 @ the page listens to MIDI IN: this byte is its own
    bne     v_own
    bl      din_in                 @ C
    cbz     r0, v_ours
    pop     {r0, lr}               @ a clock, or the end of a note from before
    cmp     r0, #0xF0
    GOTO    r3, 0x0807, 0x0381
v_ours:
    pop     {r0, lr}
    GOTO    r3, 0x0807, 0x0365     @ the end of stock's interrupt
v_own:
    bl      ensure
    add     r1, r1, #0x10
    bl      feed
    pop     {r0, lr}
    cmp     r0, #0xF0              @ displaced #2 (its Z is used)
    GOTO    r3, 0x0807, 0x0381

@ ---- USB RX (r0 = header, r7 r6 r1 = the three bytes, r12 = 0, lr = &ring head; r10 is free here) ----
    .thumb_func
usb_veneer:
    LDR6    r10
    ldrb    r10, [r10]
    cmp     r10, #2                @ the page listens to USB
    bne     uv_own
    push    {r0, r1, r2, r3, r12, lr}
    mov     r3, r1
    mov     r2, r6
    mov     r1, r7
    bl      usb_in                 @ C (header, three bytes): 0 = stock must not have it
    mov     r10, r0
    pop     {r0, r1, r2, r3, r12, lr}
    cmp     r10, #0
    bne     uv_stock
    GOTO    r10, 0x0806, 0xEFF9    @ next event
uv_own:
    and     r10, r0, #0x0F
    sub     r10, r10, #4
    cmp     r10, #3
    bhi     uv_stock
    cmp     r10, #1
    bne     uv_sysex               @ CIN 4, 6, 7
    cmp     r7, #0xF8              @ stock takes a real-time byte sent as CIN 5
    blo     uv_sysex
uv_stock:
    ldrb.w  r0, [lr, #0]           @ displaced
    GOTO    r10, 0x0806, 0xEFB5
uv_sysex:                          @ stock ignores these events; don't let them fill its ring
    push    {r0, r1, r2, r3, r12, lr}
    bl      ensure
    mov     r0, r7
    bl      feed
    cmp     r10, #1                @ CIN 5: one byte
    beq     uv_done
    LDU     r1
    mov     r0, r6
    bl      feed
    cmp     r10, #2                @ CIN 6: two bytes
    beq     uv_done
    LDU     r1
    ldrb    r0, [sp, #4]
    bl      feed
uv_done:
    pop     {r0, r1, r2, r3, r12, lr}
    GOTO    r10, 0x0806, 0xEFF9    @ next event

@ ---- card_wait: after a sector has moved, until the card is ready. Stock asks for ever, also when the card is out.
@ r0 = 0 always, which ends the driver's own loop; a card that is busy for 2 s (187 ms was the longest of 10,240 writes
@ on ours), or that has not answered for 0.1 s, is a failed sector: the driver's result byte, [r7, #0x13], says so.
@ Time is the CPU's cycle counter, since the 1 kHz tick stands still inside the critical section that SAVE uses; should
@ the counter not run, the count of questions ends it. ----
    .thumb_func
card_wait:
    push    {r4, r5, r6, r8, r9, lr}    @ r9 only keeps the stack on 8 bytes
    movw    r4, #0xEDFC            @ DEMCR.TRCENA: the counter exists
    movt    r4, #0xE000
    ldr     r0, [r4]
    orr     r0, r0, #0x01000000
    str     r0, [r4]
    movw    r4, #0x1000            @ DWT_CTRL.CYCCNTENA: and runs
    movt    r4, #0xE000
    ldr     r0, [r4]
    orr     r0, r0, #1
    str     r0, [r4]
    ldr     r5, [r4, #4]           @ since when we wait
    mov     r8, r5                 @ since when it doesn't answer
    movs    r6, #0
cw_ask:
    movw    r3, #0xCCCD            @ 0 ready, 1 busy, 2 no card or no answer
    movt    r3, #0x0805
    blx     r3
    cbz     r0, cw_ret
    ldr     r1, [r4, #4]
    cmp     r0, #1
    bne     cw_error
    mov     r8, r1
    subs    r2, r1, r5
    movw    r3, #0x6000            @ 384,000,000 cycles: 2 s at 192 MHz
    movt    r3, #0x16E3
    b       cw_late
cw_error:
    sub     r2, r1, r8
    movw    r3, #0xF800            @ 19,200,000: 0.1 s
    movt    r3, #0x0124
cw_late:
    cmp     r2, r3
    bhi     cw_fail
    adds    r6, #1
    cmp     r6, #0x400000
    blo     cw_ask
cw_fail:
    movs    r0, #4
    strb    r0, [r7, #0x13]
cw_ret:
    ldrb    r0, [r7, #0x13]        @ also a transfer that had failed before the wait
    cbz     r0, cw_out
    LDU     r1
    strb.w  r0, [r1, #0x3A]        @ for save_checked
cw_out:
    movs    r0, #0
    pop     {r4, r5, r6, r8, r9, pc}

@ ---- save_checked(folder): stock's SAVE, which looks at the card's answer only when it opens core.pyr. If any sector failed
@ meanwhile the result is 4, "failed", and not 1. The callers then mount the card again and save once more; that run finds
@ its own half-made folder (6, "exists"), which is a failure here too, so that the box SAVE FAILED comes up. ----
    .thumb_func
save_checked:
    push    {r0, lr}
    bl      ensure
    movs    r0, #0
    strb.w  r0, [r1, #0x3A]
    ldr     r0, [sp]
    movw    r3, #0xE179
    movt    r3, #0x0807
    blx     r3
    LDU     r1
    ldrb.w  r2, [r1, #0x3A]
    ldrb.w  r3, [r1, #0x3B]        @ the last run failed so
    cbnz    r2, sc_failed
    cmp     r3, #0
    beq     sc_ret
    movs    r2, #0
    strb.w  r2, [r1, #0x3B]
    cmp     r0, #6
    it      eq
    moveq   r0, #4
sc_ret:
    pop     {r1, pc}
sc_failed:
    movs    r0, #1
    strb.w  r0, [r1, #0x3B]
    movs    r0, #4
    pop     {r1, pc}

@ ---- load_checked: stock's LOAD from the panel, which looks at the card's answer only when it opens core.pyr. It is let run to its end,
@ since that is what sets the unit up again; then, if a sector failed on the way, the box LOAD FAILED, ERROR 9 (stock has a 9 only for DELETE FAIL)
@ says that the project now in memory is not whole. Not always: stock's track parser can run on for ever after a bad read. No second box over one that stock has put up. ----
    .thumb_func
load_checked:
    push    {r0, lr}
    bl      ensure
    movs    r0, #0
    strb.w  r0, [r1, #0x3A]
    ldr     r0, [sp]
    movw    r3, #0x1025
    movt    r3, #0x0808
    blx     r3
    LDU     r1
    ldrb.w  r2, [r1, #0x3A]
    cbz     r2, lc_ret
    movw    r3, #0xBEE0            @ stock's "a box is up"
    movt    r3, #0x1000
    ldrb    r2, [r3]
    cbnz    r2, lc_ret
    movs    r0, #9
    movs    r1, #1                 @ 0 SAVE, 1 LOAD, else DELETE
    movw    r3, #0x2449
    movt    r3, #0x0806
    blx     r3
lc_ret:
    pop     {r1, pc}

@ ---- ensure: r1 = U, set up once (CCM is not cleared at boot). Clobbers r2, r3 ----
    .thumb_func
ensure:
    LDU     r1
    movw    r2, #0x4D32
    movt    r2, #0x5059
    ldr     r3, [r1, #0x20]
    cmp     r3, r2
    beq     en_ret
    push    {r0, r2}
    movs    r0, #0
    movs    r3, #0x3C
en_loop:
    str     r0, [r1, r3]
    subs    r3, r3, #4
    bpl     en_loop
    strb.w  r0, [r1, #0x300]
    strb.w  r0, [r1, #0x310]
    pop     {r0, r2}
    str     r2, [r1, #0x20]
en_ret:
    bx      lr

@ ---- feed: r0 = byte, r1 = port. Clobbers r0-r3, r12 ----
    .thumb_func
feed:
    cmp     r0, #0xF8
    bhs     fd_ret                 @ real time: not part of the frame
    ldrb    r2, [r1, #2]
    cmp     r0, #0xF0
    beq     fd_start
    cmp     r2, #0
    beq     fd_ret
    cmp     r0, #0xF7
    beq     fd_end
    cmp     r0, #0x80
    bhs     fd_reset
    cmp     r2, #1
    beq     fd_id
    cmp     r2, #2
    beq     fd_op
    cmp     r2, #0x10
    beq     fd_flags
    cmp     r2, #0x53
    beq     fd_data
    @ PEEK / POKE header / CALL: septets, five to a slot
    ldrb    r3, [r1, #3]
    cmp     r2, #0x54
    ite     eq
    moveq   r12, #15
    movne   r12, #7
    cmp     r3, r12
    bhs     fd_reset               @ too long
    adds    r2, r3, #1
    strb    r2, [r1, #3]
    movs    r2, #5
    udiv    r3, r3, r2
    add     r3, r1, r3, lsl #2
    ldr     r2, [r3, #4]
    orr     r2, r0, r2, lsl #7
    str     r2, [r3, #4]
    ldrh    r2, [r1, #2]           @ st | cnt << 8
    movw    r3, #0x0752
    cmp     r2, r3
    bne     fd_ret
    movs    r2, #0x53              @ POKE header complete
    strb    r2, [r1, #2]
fd_ret:
    bx      lr
fd_start:
    movs    r2, #1
    strb    r2, [r1, #2]
    bx      lr
fd_id:
    cmp     r0, #0x7D
    bne     fd_reset
    movs    r2, #2
    strb    r2, [r1, #2]
    bx      lr
fd_op:
    cmp     r0, #0x10
    beq     fd_setop
    cmp     r0, #0x50
    beq     fd_setop
    cmp     r0, #0x52
    beq     fd_setop
    cmp     r0, #0x54
    bne     fd_reset
fd_setop:
    movs    r2, #0
    strb    r2, [r1, #3]
    str     r2, [r1, #4]
    str     r2, [r1, #8]
    str     r2, [r1, #12]
    strb    r0, [r1, #2]
    bx      lr
fd_flags:
    strb    r0, [r1, #1]
    bx      lr
fd_data:                           @ slot B = bytes left, [12] = high nibble, [13] = phase
    ldr     r3, [r1, #8]
    cmp     r3, #0
    beq     fd_ret
    ldrb    r2, [r1, #13]
    cmp     r2, #0
    bne     fd_low
    lsls    r2, r0, #4
    strb    r2, [r1, #12]
    movs    r2, #1
    strb    r2, [r1, #13]
    bx      lr
fd_low:
    subs    r3, r3, #1
    str     r3, [r1, #8]
    movs    r2, #0
    strb    r2, [r1, #13]
    ldrb    r2, [r1, #12]
    and     r0, r0, #0x0F
    orr     r0, r0, r2
    ldr     r3, [r1, #4]
    adds    r2, r3, #1
    str     r2, [r1, #4]
    strb    r0, [r3]
    bx      lr
fd_end:
    ldrh    r2, [r1, #2]
    movw    r3, #0x0750            @ PEEK, all 7 septets
    cmp     r2, r3
    beq     do_peek
    movw    r3, #0x0F54            @ CALL, all 15
    cmp     r2, r3
    bne     fd_reset
    ldrb.w  r2, [r1, #0x300]
    cmp     r2, #0
    bne     fd_reset               @ one is still waiting: keep that one
    add     r3, r1, #0x300         @ hand it to the scanner, which leaves the parser free
    ldr     r2, [r1, #4]
    str     r2, [r3, #4]
    ldr     r2, [r1, #8]
    str     r2, [r3, #8]
    ldr     r2, [r1, #12]
    str     r2, [r3, #12]
    movs    r2, #1
    strb    r2, [r3]
fd_reset:
    movs    r2, #0
    strb    r2, [r1, #2]
    bx      lr

do_peek:                           @ r1 = port; returns to feed's caller
    push    {r4, r5, r6, r7, r9, lr}
    mov     r9, r1
    movs    r2, #0
    strb    r2, [r1, #2]
    ldr     r6, [r1, #4]
    ldr     r5, [r1, #8]
    cmp     r5, #16
    it      hi
    movhi   r5, #16
    lsls    r0, r5, #1
    adds    r0, r0, #4
    bl      fopen
    EMITI   0xF0
    EMITI   0x7D
    EMITI   0x51
    movs    r4, #0
dp_loop:
    cmp     r4, r5
    bhs     dp_tail
    ldrb    r0, [r6, r4]
    bl      emit_bn
    adds    r4, r4, #1
    b       dp_loop
dp_tail:
    EMITI   0xF7
    pop     {r4, r5, r6, r7, r9, pc}

@ ---- panel scan, task context ----
    .thumb_func
scanner_veneer:
    push    {r0, r1, r2, r3, r9, lr}
    LDJ     r1
    ldrb.w  r0, [r1, #J_WANT]
    cbz     r0, sv_m4
    bl      make_task
sv_m4:
    bl      ready
    bne     sv_cont
    mov     r9, r1
    bl      run_call
    add     r9, r9, #0x10
    bl      run_call
    bl      drain
sv_cont:
    pop     {r0, r1, r2, r3, r9, lr}
    stmdb   sp!, {r4-r11, lr}      @ displaced
    GOTO    r3, 0x0801, 0xAAD5

    .thumb_func
ready:                             @ r1 = U; Z set when our RAM is set up. Clobbers r2, r3
    LDU     r1
    movw    r2, #0x4D32
    movt    r2, #0x5059
    ldr     r3, [r1, #0x20]
    cmp     r3, r2
    bx      lr

    .thumb_func
run_call:                          @ r9 = port
    push    {r4, lr}
    add     r4, r9, #0x300
    ldrb    r2, [r4]
    cmp     r2, #0
    beq     rc_ret
    LDJ     r3                     @ our task has this one's priority and can be stopped at any tick in a card call:
    mrs     r2, primask            @ then this CALL, which may be for the card as well, waits for the next scan
    cpsid   i
    ldrb.w  r0, [r3, #J_IO]
    eor     r1, r0, #1
    strb.w  r1, [r3, #J_INCALL]
    msr     primask, r2
    cbnz    r0, rc_ret
    ldr     r12, [r4, #4]          @ the parser leaves these alone until the flag is clear
    ldr     r0, [r4, #8]
    ldr     r1, [r4, #12]
    movs    r2, #0
    strb    r2, [r4]
    orr     r12, r12, #1
    blx     r12
    mov     r4, r0
    LDJ     r3
    movs    r0, #0
    strb.w  r0, [r3, #J_INCALL]
    movs    r0, #12
    bl      fopen
    EMITI   0xF0
    EMITI   0x7D
    EMITI   0x55
    lsrs    r0, r4, #24
    bl      emit_bn
    lsrs    r0, r4, #16
    bl      emit_bn
    lsrs    r0, r4, #8
    bl      emit_bn
    mov     r0, r4
    bl      emit_bn
    EMITI   0xF7
rc_ret:
    pop     {r4, pc}

    .thumb_func
drain:                             @ queue -> EP1 IN, at most one packet per scan
    push    {r4, r5, r6, r7, r8, r9, r10, lr}
    LDU     r4
    ldr     r5, [r4, #0x24]        @ head
    ldr     r6, [r4, #0x28]        @ tail
    cmp     r5, r6
    beq     dr_out
    LDJ     r1
    ldrh    r1, [r1, #J_PORT]      @ port 3 and go 1: a message of a file is on its way to the host. Ours wait for its end
    movw    r2, #0x0103
    cmp     r1, r2
    beq     dr_out
    mrs     r7, primask
    cpsid   i                      @ stock starts transfers from a higher task and from TIM2
    movw    r10, #0xBF38           @ the USB device handle
    movt    r10, #0x1000
    ldrb.w  r1, [r10, #0x112]
    cmp     r1, #3                 @ configured?
    beq     dr_up
    str     r5, [r4, #0x28]        @ nobody there: forget it
    b       dr_unmask
dr_up:
    movw    r1, #0x0920
    movt    r1, #0x5000            @ DIEPCTL1
    ldr     r1, [r1]
    cmp     r1, #0
    bpl     dr_idle
    ldrb.w  r1, [r4, #0x38]        @ EPENA: the last transfer hasn't been read yet
    adds    r1, r1, #1
    strb.w  r1, [r4, #0x38]
    cmp     r1, #100
    blo     dr_unmask              @ give it 0.2 s, then restart the endpoint as stock always does
dr_idle:
    movs    r3, #0                 @ bytes copied
    strb.w  r3, [r4, #0x38]
    mov     r9, r3                 @ bytes, and r8 the tail, at the last end of a frame
dr_copy:
    add     r1, r4, r6, lsl #2
    ldr     r2, [r1, #0x100]
    add     r1, r4, r3
    str     r2, [r1, #0x40]
    adds    r6, r6, #1
    and     r6, r6, #127
    adds    r3, r3, #4
    and     r2, r2, #0x0F
    cmp     r2, #4
    itt     ne
    movne   r9, r3
    movne   r8, r6
    cmp     r3, #60                @ always short of 64, so the transfer ends without a zero packet
    beq     dr_full
    cmp     r6, r5
    bne     dr_copy
dr_full:                           @ if stock's flush kills a packet, lose whole frames, not halves
    cmp     r9, #0
    itt     ne
    movne   r3, r9
    movne   r6, r8
    str     r6, [r4, #0x28]
    mov     r5, r3
    mov     r0, r10
    movs    r1, #0x81
    movw    r12, #0xDD4B           @ FUN_0806dd4a(dev, ep): flush the FIFO (stock does, before every send)
    movt    r12, #0x0806
    blx     r12
    movw    r1, #0x0928            @ DIEPINT1: if the last transfer ended after the mask, forget its interrupt, or
    movt    r1, #0x5000            @ the handler would switch off this one's FIFO fill
    movs    r2, #1
    str     r2, [r1]
    mov     r0, r10
    movs    r1, #0x81
    add     r2, r4, #0x40
    mov     r3, r5
    movw    r12, #0xDBDF           @ FUN_0806dbde(dev, ep, buf, len): start an IN transfer
    movt    r12, #0x0806
    blx     r12
dr_unmask:
    msr     primask, r7
dr_out:
    pop     {r4, r5, r6, r7, r8, r9, r10, pc}

@ ---- tees: once for each port whose flag is set ----
    .thumb_func
keydup_veneer:                     @ r0 = type, r1 = code
    push    {r0, r1, r2, r3, r9, lr}
    bl      ready
    bne     kd_cont
    mov     r9, r1
    ldrd    r2, r3, [sp]
    bl      kd_one
    add     r9, r9, #0x10
    bl      kd_one
kd_cont:
    ldrd    r0, r1, [sp]
    bl      key_hook
    cbnz    r0, kd_ours
    pop     {r0, r1, r2, r3, r9, lr}
    stmdb   sp!, {r4-r11, lr}      @ displaced
    GOTO    r3, 0x0802, 0xC7ED
kd_ours:                           @ stock never sees it
    pop     {r0, r1, r2, r3, r9, pc}
kd_one:
    ldrb    r0, [r9, #1]
    lsls    r0, r0, #31
    bpl     kd_ret
    push    {r3, lr}
    movs    r0, #8
    bl      fopen
    EMITI   0xF0
    EMITI   0x7D
    EMITI   0x21
    mov     r0, r2
    bl      emit_bn
    mov     r0, r3
    bl      emit_bn
    EMITI   0xF7
    pop     {r3, pc}
kd_ret:
    bx      lr

    .thumb_func
sddup_veneer:                      @ r0 = fp, r1 = buf, r2 = len, r3 = &written
    push    {r0, r1, r2, r3, r4, r5, r9, lr}
    bl      ready
    bne     sd_cont
    mov     r9, r1
    ldrd    r4, r5, [sp, #4]       @ buf, len
    cmp     r5, #30                @ one MIDI A ring
    it      hi
    movhi   r5, #30
    bl      sd_one
    add     r9, r9, #0x10
    bl      sd_one
sd_cont:
    pop     {r0, r1, r2, r3, r4, r5, r9, lr}
    stmdb   sp!, {r4-r11, lr}      @ displaced
    GOTO    r12, 0x0806, 0xB5C5    @ r3 is f_write's fourth argument
sd_one:
    ldrb    r0, [r9, #1]
    lsls    r0, r0, #30
    bpl     kd_ret
    push    {r3, lr}
    lsls    r0, r5, #1
    adds    r0, r0, #4
    bl      fopen
    EMITI   0xF0
    EMITI   0x7D
    EMITI   0x41
    movs    r2, #0
sd_loop:
    cmp     r2, r5
    bhs     sd_tail
    ldrb    r0, [r4, r2]
    bl      emit_bn
    adds    r2, r2, #1
    b       sd_loop
sd_tail:
    EMITI   0xF7
    pop     {r3, pc}

@ ---- output: fopen(r0 = frame length), then emit every byte, the last one F7. r9 = port. Only r0 is lost ----
    .thumb_func
emit_bn:                           @ low byte of r0, high nibble first
    push    {r4, lr}
    mov     r4, r0
    ubfx    r0, r4, #4, #4
    bl      emit
    and     r0, r4, #0x0F
    bl      emit
    pop     {r4, pc}

    .thumb_func
fopen:                             @ USB: interrupts stay off until the F7, so frames never interleave
    push    {r1, r2, r3, lr}
    LDU     r1
    cmp     r9, r1
    beq     fo_usb
    LDJ     r2                     @ DIN: a frame that would leave in the middle of a file on MIDI A is not made
    ldrb    r2, [r2, #J_PORT]
    subs    r2, r2, #1
    clz     r2, r2
    lsrs    r2, r2, #5
    strb.w  r2, [r9]
    pop     {r1, r2, r3, pc}
fo_usb:
    mrs     r2, primask
    cpsid   i
    str     r2, [r1, #0x2C]
    adds    r0, r0, #2
    movs    r3, #3
    udiv    r0, r0, r3             @ events needed
    ldr     r2, [r1, #0x24]
    ldr     r3, [r1, #0x28]
    subs    r2, r2, r3
    and     r2, r2, #127           @ events queued
    adds    r2, r2, r0
    movs    r3, #0
    str     r3, [r1, #0x34]
    strb.w  r3, [r1, #0x30]
    cmp     r2, #127
    bhi     fo_none
    LDJ     r2                     @ a file goes to the host, and more than 0.2 s of its message are left: this answer would come so late
    ldrh    r0, [r2, #J_PORT]      @ that the host takes it for the answer to its next question. None is better
    movw    r12, #0x0103
    cmp     r0, r12
    bne     fo_room
    ldr     r0, [r2, #J_STOP]
    ldr     r2, [r2, #J_POS]
    subs    r0, r0, r2
    cmp     r0, #600
    bls     fo_room
fo_none:
    ldrh    r2, [r1, #0x32]
    adds    r2, r2, #1
    strh    r2, [r1, #0x32]
    movs    r3, #1
fo_room:
    strb.w  r3, [r1, #0x31]
fo_ret:
    pop     {r1, r2, r3, pc}

    .thumb_func
emit:
    push    {r0, r1, r2, r3, r12, lr}
    LDU     r1
    cmp     r9, r1
    beq     em_usb
    ldrb.w  r3, [r9]
    cbnz    r3, em_ret
    movw    r3, #0x04FD            @ FUN_080704fc: MIDI A ring
    movt    r3, #0x0807
    blx     r3
    pop     {r0, r1, r2, r3, r12, pc}
em_usb:
    ldrb.w  r2, [r1, #0x30]
    add     r3, r1, r2
    strb.w  r0, [r3, #0x34]
    adds    r2, r2, #1
    cmp     r0, #0xF7
    beq     em_last
    cmp     r2, #3
    beq     em_full
    strb.w  r2, [r1, #0x30]
    pop     {r0, r1, r2, r3, r12, pc}
em_full:
    movs    r2, #0                 @ CIN 4: three bytes, more to come
em_last:                           @ CIN 5, 6, 7: ends with one, two, three bytes
    adds    r2, r2, #4
    ldrb.w  r3, [r1, #0x31]
    cmp     r3, #0
    bne     em_dropped
    ldr     r3, [r1, #0x34]
    orr     r2, r2, r3, lsl #8
    ldr     r3, [r1, #0x24]
    add     r12, r1, r3, lsl #2
    str     r2, [r12, #0x100]
    adds    r3, r3, #1
    and     r3, r3, #127
    str     r3, [r1, #0x24]
em_dropped:
    movs    r3, #0
    strb.w  r3, [r1, #0x30]
    str     r3, [r1, #0x34]
    cmp     r0, #0xF7
    bne     em_ret
    ldr     r3, [r1, #0x2C]
    msr     primask, r3
em_ret:
    pop     {r0, r1, r2, r3, r12, pc}

@ ==== the hooks of a job ====

@ What MIDI A and B send next. Stock takes a byte from the port's priority ring (clock, start...), else from its channel ring. While a file
@ goes to this port, nothing but clocks may come between its bytes: everything else that stock wants to send there is thrown away.
@ txa: both registers it sets are stock's own two loads, displaced. None but sp is live here.
    .global txa
    .global txb
    .thumb_func
txa:
    LDJ     r3
    ldrb    r1, [r3, #J_PORT]
    movw    r2, #0xDE98            @ A's priority ring
    movt    r2, #0x1000
    cmp     r1, #1
    beq     ta_job
    mov     r0, r2                 @ displaced
    movw    r4, #0xFEDE
    movt    r4, #0x2002
    GOTO    r3, 0x0807, 0x049D
ta_job:
    movw    r4, #0xDD90            @ A's channel ring
    movt    r4, #0x1000
    bl      tx_next
    bne     ta_none
    GOTO    r3, 0x0807, 0x04DB     @ send r1
ta_none:
    GOTO    r3, 0x0807, 0x04C9     @ nothing to send: stock switches the interrupt off
    .thumb_func
txb:
    LDJ     r3
    ldrb    r1, [r3, #J_PORT]
    movw    r2, #0xDEBC
    movt    r2, #0x1000
    cmp     r1, #2
    beq     tb_job
    mov     r0, r2                 @ displaced
    movw    r4, #0xFEDA
    movt    r4, #0x2002
    GOTO    r3, 0x0807, 0x03DF
tb_job:
    movw    r4, #0xDE14
    movt    r4, #0x1000
    bl      tx_next
    bne     tb_none
    GOTO    r3, 0x0807, 0x041B
tb_none:
    GOTO    r3, 0x0807, 0x040B

@ r2 = priority ring, r4 = channel ring ([0] read, [1] write, from [3] on the bytes), r3 = J. Z set: send r1. Z clear: nothing now
    .thumb_func
tx_next:
    ldrb    r0, [r2]
    ldrb    r1, [r2, #1]
    cmp     r0, r1
    beq     tn_ours
    add     r1, r2, r0
    ldrb    r1, [r1, #3]
    adds    r0, r0, #1
    and     r0, r0, #31
    strb    r0, [r2]
    cmp     r1, #0xF8
    bne     tx_next                @ start, stop, song position, SysEx passing through: not now
    bx      lr
tn_ours:
    ldrb    r0, [r4, #1]           @ notes and controllers: thrown away, at each interrupt, so that the ring never fills
    ldrb    r1, [r4]
    cmp     r0, r1
    beq     tn_file
    push    {r2, lr}
    mov     r0, r4
    bl      stray                  @ C: notes what was the end of a note, and stops behind a clock that passes through
    pop     {r2, lr}
    LDJ     r3
    cbz     r0, tn_file
    movs    r1, #0xF8
    cmp     r1, r1
    bx      lr
tn_file:
    ldrb    r0, [r3, #J_GO]
    cmp     r0, #1
    bne     tn_ret
    ldrh    r0, [r3, #J_GUARD]     @ is the next clock so near that our byte would be in its way?
    cbz     r0, tn_credit
    movw    r1, #0xBF20            @ counts 3, 2, 1, 0; the clock goes out with the tick that finds 0
    movt    r1, #0x1000
    ldr     r1, [r1]
    lsls    r1, r1, #30
    bne     tn_credit
    mov     r12, #0x40000000       @ TIM2, in us: ARR - CNT are left
    ldr     r1, [r12, #0x24]
    ldr     r12, [r12, #0x2C]
    sub     r1, r12, r1
    cmp     r1, r0
    blo     tn_none
tn_credit:
    ldrh    r0, [r3, #J_CREDIT]
    cbz     r0, tn_none
    subs    r0, r0, #1
    strh    r0, [r3, #J_CREDIT]
    ldr     r1, [r3, #J_POS]
    ldr     r0, [r3, #J_STOP]
    cmp     r1, r0
    bhs     tn_extra
    adds    r0, r1, #1
    str     r0, [r3, #J_POS]
    lsrs    r0, r1, #14            @ blocks of 16,384
    add     r0, r3, r0, lsl #2
    ldr     r0, [r0, #J_BLK]
    ubfx    r1, r1, #0, #14
    ldrb    r1, [r0, r1]
    cmp     r0, r0
    bx      lr
tn_extra:
    ldrb    r1, [r3, #J_EXTRA]
    cbz     r1, tn_none
    movs    r0, #0
    strb    r0, [r3, #J_EXTRA]
    mvns    r1, r1
    uxtb    r1, r1
    cmp     r0, r0
    bx      lr
tn_none:
    movs    r0, #1
    cmp     r0, #0
tn_ret:
    bx      lr

@ Stock's USB sends (r0 = status byte, r1, r2 = data): during a file only clocks
    .global usbput
    .global usbflush
    .thumb_func
usbput:
    LDJ     r3
    ldrb    r3, [r3, #J_PORT]
    cmp     r3, #3
    bne     up_stock
    cmp     r0, #0xF8
    beq     up_stock
    b       usb_stray              @ C: notes the end of a note, and throws it away
up_stock:
    push    {r4, r5, r6, lr}       @ displaced
    mov     r6, r0
    GOTO    r3, 0x0802, 0x2FF5

@ Stock starts its transfer whether or not the last one has been read, which would tear a hole in the file. During one, clocks that find
@ the endpoint busy are counted instead, and leave first in our next packet
    .thumb_func
usbflush:
    LDJ     r3
    ldrb    r2, [r3, #J_PORT]
    cmp     r2, #3
    bne     uf_stock
    movw    r2, #0x0920            @ DIEPCTL1, bit 31: not read yet
    movt    r2, #0x5000
    ldr     r2, [r2]
    cmp     r2, #0
    bmi     uf_busy
uf_stock:
    push    {r4, r5, r6, lr}       @ displaced
    movw    r6, #0x0524
    movt    r6, #0x1000
    GOTO    r3, 0x0802, 0x308D
uf_busy:
    movw    r1, #0x0524            @ stock's ring: [0] write, [4] read pointer, four bytes an event, all of them clocks (usbput)
    movt    r1, #0x1000
    mrs     r12, primask
    cpsid   i
    ldr     r2, [r1]
    ldr     r0, [r1, #4]
    str     r2, [r1, #4]
    subs    r2, r2, r0
    ubfx    r2, r2, #2, #6
    ldr     r0, [r3, #J_CLK]
    add     r0, r0, r2
    str     r0, [r3, #J_CLK]
    msr     primask, r12
    bx      lr

@ Start, Continue, Stop from outside (MIDI IN, USB, CV; r0 = the byte), during a job: not for us. A clock is
    .global realtime_in
    .global song_position_in
    .thumb_func
realtime_in:
    LDJ     r3
    ldrb    r3, [r3, #J_ACTIVE]
    cbz     r3, ri_stock
    cmp     r0, #0xF8
    it      ne
    bxne    lr
ri_stock:
    push    {r4, r5, r6, r7, lr}   @ displaced
    movw    r3, #0xFDAD
    movt    r3, #0x0806
    cmp     r0, #0xF8              @ displaced: its flags are used, so last
    bx      r3
    .thumb_func
song_position_in:
    LDJ     r3
    ldrb    r3, [r3, #J_ACTIVE]
    cbz     r3, sp_stock
    bx      lr
sp_stock:
    GOTO    r3, 0x0806, 0x81C5

@ ---- what the unit shows as its name and version. '@' is the stock font's full stop, and '"',
@ which was empty in that font, is a zero with a line through it (build.py), since the font's own 0 looks like its O. ----
    .global info_text
    .global splash_text
    .balign 4
info_text:                         @ 0x08051AA4 points here: SETTINGS > INFO, through snprintf into 30 bytes
    .asciz  "pyram\"d m6   pyraos %d@%02d"
    .balign 4
splash_text:                       @ 0x0802B890 points here: the start-up screen's first line (stock: "pyraos"); the second stays "4@03"
    .asciz  "pyram\"d m6"
    .balign 4

@ ---- rx_read <- bl at 0x08070378, where stock reads the byte that came at MIDI IN (r0 = USART3). Reading it clears the UART's complaints about it (a
@ byte lost, a stop bit missing), and stock never looks at them: they are kept for the page. The status is read before the byte, as the chip wants it ----
    .global rx_read
    .thumb_func
rx_read:
    ldrh    r1, [r0]
    LDR6    r3
    strb    r1, [r3, #1]
    GOTO    r3, 0x0801, 0xFD9D     @ stock's own reading of the data register, which returns

@ ---- window_read <- bl at 0x0806A144, in FatFs's move_window: the one place where a sector is read into the sector buffer that directories and the FAT share
@ (r4 = the file system; + 0x34 the number of the sector in the buffer, set by the caller when the read was good). A read that fails can have filled the
@ buffer all the same, and stock leaves the old number standing: the next change to the old sector then writes the new one's bytes over it. Now a buffer
@ after a failed read is no sector's, and is read again. This guards stock's own SAVE, LOAD and DELETE too ----
    .global window_read
    .thumb_func
window_read:
    push    {r3, lr}
    movw    r12, #0x2159           @ stock's disk_read(drive, buffer, sector, 1)
    movt    r12, #0x0802
    blx     r12
    cbz     r0, wr_ret
    mov     r3, #-1
    str     r3, [r4, #0x34]
wr_ret:
    pop     {r3, pc}
    .balign 4
