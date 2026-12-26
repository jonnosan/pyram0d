@ As card-helper.s, for a Pyramid with 4.03-M5 or later: nothing is held up while the card works, so MIDI clock, notes and the player go on. The page
@ puts it in the Pyramid's memory for its card work (`HELPER_FREE` in src/map.ts). It is not part of the firmware. Tried in an emulator only.
@ +0x00 run(block): block = fn, a0, a1, a2, a3, stack top, result, mount: eight words. Calls fn(a0..a3) on a stack of its own (the panel task's 400
@   bytes are too few for FatFs) if the card is free, and answers what it answers. If not, NOTHING has been called and the answer is
@     -100  the unit's SAVE/LOAD page is up, or the card is about to be mounted or unmounted for it
@     -101  the task that plays has a command for the card waiting, or isn't asleep at its clock: ask again
@     -102  the card isn't mounted any more as we left it. `mount`: 0 don't look (while we mount it), else 0x10000 + the number that
@           FatFs gave our mount (the halfword at +6 of the volume that 0x2002FEAC points to). The unit takes 0.1 s and more to mount the card
@           for the page, and page 4 comes only at the end of that; the number changes early on
@   FatFs itself answers 0 to 19. The answer is in the block as well (+24).
@ +0x40 crc(ptr, len): CRC-32 (zlib's).
@
@ Why that is enough. FatFs and the driver under it never sleep, mask or call back, and share static memory: one caller at a time. A CALL runs in the
@ panel's task (priority 1). The idle task and the display's (0) can't run while it works. The SysEx pages' task (1) stays out while `incall` of
@ pyram0d-m6.s is set, which is around every CALL, and a CALL waits for its `io`. The task that plays (2) can cut in, but goes to the card only for a
@ command 0x6A, which is made only on page 4; and page 4 comes only from the idle task. So: no page 4, no such command waiting and that task asleep
@ when we begin means none until we end. 4.03-M4 and earlier lack `incall` and `io`: for them it stays with card-helper.s.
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
    mov     r5, sp
    ldr     r6, [r4, #20]
    bic     r6, r6, #7
    ldr     r12, [r4]
    ldr     r0, [r4, #4]
    ldr     r1, [r4, #8]
    ldr     r2, [r4, #12]
    ldr     r3, [r4, #16]
    orr     r12, r12, #1
    mov     sp, r6                 @ the task's own stack pointer: interrupts work on another, a task switch puts 64 bytes here
    blx     r12
    mov     sp, r5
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

    .thumb_func
gate:                              @ r4 = block; r0 = 0: go on. Clobbers r1, r2, r3, r5, r6, r12
    movw    r3, #0x0D68            @ the unit's state: the page
    movt    r3, #0x1000
    ldr     r3, [r3]
    ldrb.w  r3, [r3, #0x133]
    cmp     r3, #4
    beq     g_page
    movw    r3, #0xFAA9            @ what the idle task is asked for: to mount the card, to unmount it
    movt    r3, #0x2002
    ldrb    r1, [r3]
    ldrb    r2, [r3, #1]
    orrs    r1, r2
    bne     g_page
    ldr     r1, [r4, #28]
    cbz     r1, g_core
    ldr.w   r2, [r3, #0x403]       @ 0x2002FEAC, FatFs's volume
    cbz     r2, g_gone
    ldrb    r5, [r2]               @ 0 while it is being mounted
    cbz     r5, g_gone
    ldrh    r2, [r2, #6]           @ its number, another one with each mount
    uxth    r1, r1
    cmp     r1, r2
    bne     g_gone
g_core:
    movw    r3, #0xC78C            @ the queue of the task that plays
    movt    r3, #0x1000
    ldr     r1, [r3, #8]           @ the semaphore of its clock
    ldr     r3, [r3]
    mrs     r12, primask
    cpsid   i                      @ under 1 us for an empty queue
    mvn     r0, #100               @ -101
    ldr     r2, [r1, #0x24]        @ how many tasks sleep there
    cbz     r2, g_out
    ldr     r2, [r3, #0x38]        @ commands waiting
    ldr     r1, [r3, #12]          @ the last one read
g_next:
    cbz     r2, g_free
    adds    r1, #4
    ldr     r5, [r3, #4]
    cmp     r1, r5
    it      hs
    ldrhs   r1, [r3]
    ldr     r5, [r1]
    ubfx    r5, r5, #8, #16
    movw    r6, #0xF56A
    subs    r2, #1
    cmp     r5, r6
    bne     g_next
    b       g_out
g_free:
    movs    r0, #0
g_out:
    msr     primask, r12
    bx      lr
g_gone:
    mvn     r0, #101               @ -102
    bx      lr
g_page:
    mvn     r0, #99                @ -100
    bx      lr
    .balign 4, 0
