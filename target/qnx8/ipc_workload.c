/*
 * KevScope Reference Target Workload for QNX Neutrino RTOS 8.0 (QNX SDP 8.0)
 * Demonstrates native QNX microkernel IPC (ChannelCreate/MsgSend/MsgReceive/MsgReply),
 * priority inversion vs PTHREAD_PRIO_INHERIT remediation, Adaptive Partitioning (APS)
 * telemetry, and custom user trace events captured by QNX tracelogger (.kev).
 *
 * Build: qcc -Vgcc_ntox86_64 -O2 -Wall -o ipc_workload ipc_workload.c -lpthread
 * Run on QNX 8.0 (QEMU x86_64 or Raspberry Pi 5):
 *   ./ipc_workload --mode inversion   (reproduces unbounded priority inversion)
 *   ./ipc_workload --mode fixed       (enables PTHREAD_PRIO_INHERIT + fixed priority channel)
 */

#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#ifdef __QNX__
#include <sys/neutrino.h>
#include <sys/syspage.h>
#include <sys/trace.h>
#include <sys/sched_aps.h>
#endif

#define AEB_CTRL_PRIO       63
#define MED_TELEMETRY_PRIO  30
#define LOW_LOGGER_PRIO     10
#define TRACE_CLASS_KEVSCOPE 1

typedef struct {
    uint32_t seq;
    uint32_t sensor_mm;
    uint64_t ts_ns;
} brake_msg_t;

typedef struct {
    uint32_t seq;
    uint32_t brake_cmd_bar;
    uint32_t status;
} brake_reply_t;

static pthread_mutex_t g_can_bus_lock;
static volatile int g_running = 1;
static int g_chid = -1;

static uint64_t now_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}

static void busy_spin_us(uint32_t us) {
    uint64_t target = now_ns() + (uint64_t)us * 1000ULL;
    while (now_ns() < target) {
        __asm__ volatile("" ::: "memory");
    }
}

static void emit_qnx_user_event(uint32_t event_id, const char *label) {
#ifdef __QNX__
    TraceEvent(_NTO_TRACE_INSERTUSRSTREVENT, event_id, label);
#else
    (void)event_id;
    (void)label;
#endif
}

static void set_thread_prio(int prio) {
    struct sched_param sp;
    memset(&sp, 0, sizeof(sp));
    sp.sched_priority = prio;
    pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);
}

/* Low-priority CAN logger that acquires shared CAN bus mutex */
static void *low_logger_thread(void *arg) {
    (void)arg;
    set_thread_prio(LOW_LOGGER_PRIO);
    while (g_running) {
        pthread_mutex_lock(&g_can_bus_lock);
        emit_qnx_user_event(101, "can_logger:lock_acquired");
        busy_spin_us(320);
        emit_qnx_user_event(102, "can_logger:lock_release");
        pthread_mutex_unlock(&g_can_bus_lock);
        usleep(1200);
    }
    return NULL;
}

/* Medium-priority telemetry compressor that preempts low_logger */
static void *med_telemetry_thread(void *arg) {
    (void)arg;
    set_thread_prio(MED_TELEMETRY_PRIO);
    while (g_running) {
        emit_qnx_user_event(201, "telemetry_tx:burst_start");
        busy_spin_us(410);
        emit_qnx_user_event(202, "telemetry_tx:burst_done");
        usleep(1500);
    }
    return NULL;
}

/* High-priority AEB safety controller using QNX native MsgSend + CAN mutex */
static void *high_aeb_thread(void *arg) {
    (void)arg;
    set_thread_prio(AEB_CTRL_PRIO);

#ifdef __QNX__
    int coid = ConnectAttach(0, 0, g_chid, _NTO_SIDE_CHANNEL, 0);
#endif
    uint32_t seq = 0;

    while (g_running && seq < 40) {
        uint64_t t0 = now_ns();
        emit_qnx_user_event(301, "adas_aeb_ctrl:cycle_start");

        pthread_mutex_lock(&g_can_bus_lock);
        brake_msg_t msg = { .seq = seq, .sensor_mm = 420U, .ts_ns = t0 };
        brake_reply_t rep = { 0 };
#ifdef __QNX__
        if (coid >= 0) {
            MsgSend(coid, &msg, sizeof(msg), &rep, sizeof(rep));
        }
#else
        (void)msg;
        (void)rep;
        busy_spin_us(25);
#endif
        pthread_mutex_unlock(&g_can_bus_lock);

        uint64_t elapsed_us = (now_ns() - t0) / 1000ULL;
        if (elapsed_us > 250ULL) {
            emit_qnx_user_event(399, "adas_aeb_ctrl:DEADLINE_MISS");
        }
        seq++;
        usleep(2000);
    }

#ifdef __QNX__
    if (coid >= 0) ConnectDetach(coid);
#endif
    g_running = 0;
    return NULL;
}

/* Native QNX Neutrino IPC Server responding to AEB brake actuation commands */
static void *brake_ipc_server(void *arg) {
    (void)arg;
    set_thread_prio(AEB_CTRL_PRIO - 2);
#ifdef __QNX__
    while (g_running) {
        brake_msg_t msg;
        int rcvid = MsgReceive(g_chid, &msg, sizeof(msg), NULL);
        if (rcvid > 0) {
            brake_reply_t rep = {
                .seq = msg.seq,
                .brake_cmd_bar = (msg.sensor_mm < 500U) ? 85U : 0U,
                .status = 0U
            };
            busy_spin_us(18);
            MsgReply(rcvid, EOK, &rep, sizeof(rep));
        }
    }
#endif
    return NULL;
}

int main(int argc, char **argv) {
    int fixed_mode = 0;
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--mode") == 0 && i + 1 < argc && strcmp(argv[i + 1], "fixed") == 0) {
            fixed_mode = 1;
        }
    }

    pthread_mutexattr_t mattr;
    pthread_mutexattr_init(&mattr);
    if (fixed_mode) {
        /* Remediation: Priority Inheritance prevents unbounded priority inversion */
        pthread_mutexattr_setprotocol(&mattr, PTHREAD_PRIO_INHERIT);
    } else {
        pthread_mutexattr_setprotocol(&mattr, PTHREAD_PRIO_NONE);
    }
    pthread_mutex_init(&g_can_bus_lock, &mattr);
    pthread_mutexattr_destroy(&mattr);

#ifdef __QNX__
    unsigned ch_flags = fixed_mode ? _NTO_CHF_FIXED_PRIORITY : 0U;
    g_chid = ChannelCreate(ch_flags);
    if (g_chid == -1) {
        perror("ChannelCreate");
        return EXIT_FAILURE;
    }
    printf("[KevScope QNX 8.0 Target] Mode=%s chid=%d\n", fixed_mode ? "FIXED_PRIO_INHERIT" : "INVERSION_DEMO", g_chid);
#else
    printf("[KevScope Host Dry-Run] Mode=%s (compile with QNX SDP 8.0 qcc for native Neutrino IPC)\n",
           fixed_mode ? "FIXED_PRIO_INHERIT" : "INVERSION_DEMO");
#endif

    pthread_t t_srv, t_low, t_med, t_high;
    pthread_create(&t_srv, NULL, brake_ipc_server, NULL);
    pthread_create(&t_low, NULL, low_logger_thread, NULL);
    pthread_create(&t_med, NULL, med_telemetry_thread, NULL);
    pthread_create(&t_high, NULL, high_aeb_thread, NULL);

    pthread_join(t_high, NULL);
    g_running = 0;
    pthread_join(t_med, NULL);
    pthread_join(t_low, NULL);
#ifdef __QNX__
    ChannelDestroy(g_chid);
#endif
    pthread_join(t_srv, NULL);
    pthread_mutex_destroy(&g_can_bus_lock);
    return EXIT_SUCCESS;
}
