@ As card-helper.s, for a Pyramid with 4.03-M5 or later, and with a guard against the unit's own card work. The page puts it in the Pyramid's memory
@ for its card work (`HELPER_GUARDED` in src/map.ts). It is not part of the firmware. In this form tried in an emulator only.
@   The card is used inside stock's critical section, as stock's SAVE (0x08026750) and card-helper.s do: entered when the guard has let the call through,
@ left on every way out. Meanwhile MIDI clock, MIDI in and out, USB and every other task wait for the call to end, so the page refuses card work while
@ clock goes out. An earlier form left all that running: on our Pyramid (27 Dec 2026) 7 of 420 starts of the card failed with it, MOUNT saying no, against
@ 0 of 400 with card-helper.s; and card-helper.s without the critical section hung the unit. Why is not known.
@ +0x00 run(block): block = fn, a0, a1, a2, a3, stack top, result, mount: eight words. The page writes the first seven; `mount` is the helper's own, and
@   the page sets it to 0 once, before the first call. Works on a stack of its own (the panel task's 400 bytes are too few for FatFs).
@     fn 0  begin: unmount, card off, card's init, is there a card, mount, all in this one call; then `mount` = 0x10000 + the number that FatFs gave
@           this mount (the halfword at +6 of the volume that 0x2002FEAC points to). Answers 0; or 1 no card, 2 or 3 it can't be read, with `mount` = 0:
@           the page may ask again, since it starts with the unmount
@     fn 1  end: unmount, card off. `mount` = 0. Answers 0
@     else  a file call, fn(a0..a3): only on the mount that `begin` made. Answers what FatFs answers, 0 to 19
@   If the card isn't free, NOTHING has been called and the answer is
@     -100  the unit's SAVE/LOAD page is up, or the idle task is asked to mount or unmount the card for it, or is in the middle of that
@     -101  ask again: the task that plays has a command for the card waiting, or isn't asleep at its clock; or, at `begin`, the display's is at work
@     -102  the card isn't mounted any more as `begin` left it
@   The answer is in the block as well (+24).
@ +0x40 crc(ptr, len): CRC-32 (zlib's).
@
@ Why the guard is needed as well: the critical section keeps everybody out while we work, but not from having been in the middle of the card when we
@ came. FatFs and the driver under it never sleep or call back, and share static memory: one caller at a time. A CALL runs in the panel's task (priority
@ 1), never in an interrupt and never inside a critical section. The idle task and the display's (0) can't run before the CALL is over, so what they are
@ in the middle of when we begin is all there is to know of them. The SysEx pages' task (1) stays out while `incall` of pyram0d-m6.s is set, which is
@ around every CALL, and a CALL waits for its `io`. The task that plays (2) can cut in between the guard and the critical section, but goes to the card
@ only for a command 0x6A, which is made only on page 4; page 4 comes only from the idle task. 4.03-M4 and earlier lack `incall` and `io`: for them it
@ stays with card-helper.s, which has no such guard.
@   The guard has a mask of its own (PRIMASK, for its walk through the scheduler's list) and gives it back before the critical section (BASEPRI and a
@ count) begins. No task switch can happen on the borrowed stack: one that falls due waits until `leave`, which is called on the task's own.
@   Idle: its hook, 0x0802B7A4, clears a request (0x2002FAA9 mount, 0x2002FAAA unmount) and then calls 0x080282D0(1) or 0x0802873C, which set the page
@ byte last (mount) or after the card's part (unmount); the card's init comes BEFORE the unmount that changes the mount number. So between the request
@ and the page byte only idle's own stack tells. Its saved context says where it stands: the hook runs at one stack depth, and from the instruction
@ after the request is cleared to the return, 0x0802B7CD or 0x0802B7C1 (or, for one instruction, the call itself) is in its PC, its LR, or the word
@ under the hook's frame, where each of the functions called there, also those jumped to at the end, pushes LR first.
@   The display's task reads the card's folders for the page. It may still be in that when idle has taken the page away; it never sleeps inside FatFs,
@ so if it isn't ready to run it isn't in it. A file or folder it had open is refused by FatFs after a new mount.
    .syntax unified
    .cpu cortex-m4
    .thumb
    .text
    .thumb_func
run:
    push    {r4, r5, r6, lr}
    mov     r4, r0
    bl      gate
    cbnz    r0, r_out
    bl      enter
    mov     r5, sp
    ldr     r6, [r4, #20]
    bic     r6, r6, #7
    ldm     r4, {r0, r1, r2, r3, r12}      @ fn, a0 to a3
    mov     sp, r6
    cmp     r0, #2
    blo     several
    orr     lr, r0, #1
    mov     r0, r1
    mov     r1, r2
    mov     r2, r3
    mov     r3, r12
    blx     lr
r_back:
    mov     sp, r5
    mov     r5, r0
    bl      leave
    mov     r0, r5
r_out:
    str     r0, [r4, #24]
    pop     {r4, r5, r6, pc}
    .balign 0x40
    .thumb_func
crc:
    push    {r4, lr}
    movw    r4, #0x8320
    movt    r4, #0xEDB8
    mvn     r3, #0
c_byte:
    cbz     r1, c_done
    ldrb    r2, [r0], #1
    eors    r3, r2
    movs    r2, #8
c_bit:
    lsrs    r3, r3, #1
    it      cs
    eorcs   r3, r4
    subs    r2, #1
    bne     c_bit
    subs    r1, #1
    b       c_byte
c_done:
    mvns    r0, r3
    pop     {r4, pc}

several:                           @ r0 = 0 begin, 1 end; each step is called with 0: drive 0
    movs    r1, #0
    str     r1, [r4, #28]
    adr     r6, s_begin
    cbz     r0, s_next
    adr     r6, s_end
s_next:
    ldr     r3, [r6], #4
    cbz     r3, s_done
    movs    r0, #0
    orr     r3, r3, #1
    blx     r3
    ldrb    r3, [r6, #-4]
    lsls    r3, r3, #31            @ odd: its answer counts
    beq     s_next
    cmp     r0, #0
    beq     s_next
    b       r_back
s_done:
    movs    r0, #0
    ldr     r1, [r4]
    cmp     r1, #0
    bne     r_back
    bl      volume
    str     r2, [r4, #28]
    b       r_back
    .balign 4
s_begin:
    .word   0x0802BD34, 0x0802BCD8, 0x0805CA00, 0x0802BCE9, 0x0802BCFD, 0      @ unmount, SD off, SD init, card there?, mount
s_end:
    .word   0x0802BD34, 0x0802BCD8, 0

enter:                             @ stock's critical section; clobbers r0 to r3
    ldr.w   pc, w_enter
leave:
    ldr.w   pc, w_leave
w_enter:
    .word   0x0806706D
w_leave:
    .word   0x080670AD

volume:                            @ r2 = 0x10000 + the number of the mount that is up, or 0. Clobbers r3
    movw    r3, #0xFEAC
    movt    r3, #0x2002
    ldr     r2, [r3]
    cbz     r2, v_ret
    ldrb    r3, [r2]               @ 0 while it is being mounted
    ldrh    r2, [r2, #6]           @ another one with each mount
    orr     r2, r2, #0x10000
    cbnz    r3, v_ret
    movs    r2, #0
v_ret:
    bx      lr

    .thumb_func
gate:                              @ r4 = block; r0 = 0: go on. Clobbers r1, r2, r3, r5, r6, r12
    push    {lr}
    movw    r3, #0x0D68            @ the unit's state: the page
    movt    r3, #0x1000
    ldr     r3, [r3]
    ldrb.w  r3, [r3, #0x133]
    cmp     r3, #4
    beq     g_page
    movw    r3, #0xFAA9            @ what idle is asked for: to mount the card, to unmount it
    movt    r3, #0x2002
    ldrb    r1, [r3]
    ldrb    r2, [r3, #1]
    orrs    r1, r2
    bne     g_page

    mrs     r12, primask
    cpsid   i                      @ about 1 us for an empty queue
    movw    r1, #0xFD10            @ the ready list of priority 0: its end; its count is 8 before
    movt    r1, #0x2002
    movw    r5, #0x4449            @ "IDLE"
    movt    r5, #0x454C
    mov     r2, r1
g_find:
    ldr     r2, [r2, #4]
    cmp     r2, r1
    beq     g_opening              @ idle is always ready: not to be found means we don't know
    ldr     r3, [r2, #12]          @ the task
    ldr     r6, [r3, #0x34]        @ its name
    cmp     r6, r5
    bne     g_find
    ldr     r1, [r3, #0x30]        @ where its stack begins
    add     r1, r1, #0x20C         @ its stack pointer in the body of its hook
    ldr     r3, [r3]               @ saved there: r4 to r11, then r0 to r3, r12, lr, pc, psr
    ldr     r5, [r3, #60]
    add     r6, r3, #64            @ its stack pointer
    lsls    r5, r5, #22
    it      mi
    addmi   r6, #4                 @ psr bit 9: a word was left out for alignment
    cmp     r6, r1
    bhi     g_idle_ok
    ldr     r5, [r1, #12]          @ is that the hook, called from idle's loop?
    movw    r2, #0x4821
    movt    r2, #0x0804
    cmp     r5, r2
    bne     g_idle_ok
    movw    r2, #0xB7BC            @ from the call of the unmount to the end of that of the mount: 0x0802B7BC to 0x0802B7CD
    movt    r2, #0x0802
    ldr     r5, [r3, #52]          @ lr
    subs    r5, r2
    cmp     r5, #0x12
    blo     g_opening
    ldr     r5, [r3, #56]          @ pc
    subs    r5, r2
    cmp     r5, #4                 @ 0x0802B7C0: the end of the hook on every pass; after an unmount LR tells
    it      ne
    cmpne   r5, #0x12
    blo     g_opening
    cmp     r6, r1
    beq     g_idle_ok              @ nothing pushed under the hook's frame
    ldr     r5, [r1, #-4]
    subs    r5, r2
    cmp     r5, #0x12
    blo     g_opening
g_idle_ok:

    mvn     r0, #101               @ -102
    ldr     r1, [r4, #28]
    ldr     r5, [r4]
    cbz     r5, g_screen
    orrs    r3, r1, r5             @ ending what never began: nothing to compare
    cmp     r3, #1
    beq     g_core
    bl      volume
    cmp     r1, r2
    bne     g_out
    cbnz    r1, g_core
    b       g_out
g_screen:
    movw    r3, #0xFD08
    movt    r3, #0x2002
    ldr     r3, [r3]
    cmp     r3, #1
    bne     g_busy
g_core:
    movw    r3, #0xC78C            @ the queue of the task that plays
    movt    r3, #0x1000
    ldr     r1, [r3, #8]           @ the semaphore of its clock
    ldr     r3, [r3]
    ldr     r2, [r1, #0x24]        @ how many tasks sleep there
    cbz     r2, g_busy
    ldr     r2, [r3, #0x38]        @ commands waiting
    ldr     r1, [r3, #12]          @ the last one read
    movw    r6, #0xF56A
g_next:
    cbz     r2, g_free
    adds    r1, #4
    ldr     r5, [r3, #4]
    cmp     r1, r5
    it      hs
    ldrhs   r1, [r3]
    ldr     r5, [r1]
    ubfx    r5, r5, #8, #16
    subs    r2, #1
    cmp     r5, r6
    bne     g_next
g_busy:
    mvn     r0, #100               @ -101
    b       g_out
g_free:
    movs    r0, #0
    b       g_out
g_page:
    mrs     r12, primask
g_opening:
    mvn     r0, #99                @ -100
g_out:
    msr     primask, r12
    pop     {pc}
