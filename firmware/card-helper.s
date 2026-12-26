@ Runs in RAM on a Pyramid with our firmware, 4.03-M3 or M4 (later ones: card-helper-m5.s); the page puts it there for its card work (`HELPER` in src/map.ts). Two entries, both f(arg0, arg1) for CALL.
@ run(block): block = fn, a0, a1, a2, a3, stack top, result. Calls fn(a0..a3) in the stock critical section, as SAVE
@   does, on a stack of its own (the panel task's 400 bytes are too few for FatFs).
@ crc(ptr, len): CRC-32 (zlib's).
    .syntax unified
    .cpu cortex-m4
    .thumb
    .text
    .thumb_func
run:
    push    {r4, r5, r6, lr}
    mov     r4, r0
    movw    r3, #0x706D            @ FUN_0806706c: enter critical
    movt    r3, #0x0806
    blx     r3
    mov     r5, sp
    ldr     r6, [r4, #20]
    mov     sp, r6
    ldr     r12, [r4]
    ldr     r0, [r4, #4]
    ldr     r1, [r4, #8]
    ldr     r2, [r4, #12]
    ldr     r3, [r4, #16]
    orr     r12, r12, #1
    blx     r12
    mov     sp, r5
    str     r0, [r4, #24]
    movw    r3, #0x70AD            @ FUN_080670ac: leave critical
    movt    r3, #0x0806
    blx     r3
    ldr     r0, [r4, #24]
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
