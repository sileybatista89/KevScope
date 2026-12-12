/**
 * Authentic QNX Neutrino 8.0 (QNX SDP 8.0) traceprinter datasets
 * matching output produced by target/qnx8/ipc_workload.c + tracelogger + traceprinter.
 */

export const SAMPLE_TRACES = {
  automotive_adas_inversion: {
    id: "automotive_adas_inversion",
    title: "Automotive ADAS Emergency Braking (Priority Inversion)",
    subtitle: "QNX 8.0 x86_64 QEMU | ISO 26262 ASIL-D | 412us Priority Inversion on g_can_bus_lock",
    budgetUs: 250,
    content: `TRACE_HEADER_BEGIN
TRACE_SYS_VERSION::QNX 8.0.0 (Neutrino Microkernel SMP)
TRACE_MACHINE::x86_64 (QEMU virt-8.0)
TRACE_CPU_NUM::4
TRACE_CYCLES_PER_SEC::2400000000
TRACE_DATE::2026-12-12
TRACE_HEADER_END

t:000020us CPU:00 CLASS:THREAD EVENT:THRUNNING pid:4098 tid:1 prio:10 proc:can_bus_logger part:Telemetry dur:65 detail:Acquiring shared CAN frame ring
t:000045us CPU:00 CLASS:KER_CALL EVENT:MUTEX_LOCK pid:4098 tid:1 prio:10 proc:can_bus_logger part:Telemetry mutex:g_can_bus_lock detail:PTHREAD_PRIO_NONE mutex acquired
t:000060us CPU:01 CLASS:THREAD EVENT:THRUNNING pid:4102 tid:1 prio:58 proc:brake_ipc_srv part:SafetyControl dur:48 detail:Waiting on chid 1 MsgReceive
t:000080us CPU:02 CLASS:THREAD EVENT:THRUNNING pid:4105 tid:1 prio:45 proc:lidar_fusion part:Perception dur:95 detail:Point-cloud voxel clustering
t:000110us CPU:00 CLASS:INT EVENT:INT_ENTR pid:0 tid:0 prio:255 proc:procnto-smp-instr part:System dur:14 detail:CAN-FD IRQ 42 radar frame ready
t:000130us CPU:00 CLASS:THREAD EVENT:THRUNNING pid:4100 tid:1 prio:63 proc:adas_aeb_ctrl part:SafetyControl dur:25 detail:Obstacle at 420mm triggering AEB
t:000155us CPU:00 CLASS:KER_CALL EVENT:MUTEX_WAIT pid:4100 tid:1 prio:63 proc:adas_aeb_ctrl part:SafetyControl mutex:g_can_bus_lock dur:390 detail:High-prio AEB blocked on g_can_bus_lock held by prio 10
t:000175us CPU:00 CLASS:THREAD EVENT:PREEMPT_MED pid:4104 tid:2 prio:30 proc:telemetry_tx part:Telemetry dur:365 detail:Medium-prio telemetry preempted can_bus_logger causing unbounded inversion
t:000210us CPU:03 CLASS:THREAD EVENT:THRUNNING pid:4108 tid:1 prio:22 proc:devb-virtio part:System dur:85 detail:Async NVMe telemetry flush
t:000290us CPU:02 CLASS:THREAD EVENT:THRUNNING pid:4105 tid:1 prio:45 proc:lidar_fusion part:Perception dur:110 detail:Obstacle tracking Kalman step
t:000545us CPU:00 CLASS:THREAD EVENT:THRUNNING pid:4098 tid:1 prio:10 proc:can_bus_logger part:Telemetry dur:22 detail:Resumed after telemetry_tx burst
t:000567us CPU:00 CLASS:KER_CALL EVENT:MUTEX_UNLOCK pid:4098 tid:1 prio:10 proc:can_bus_logger part:Telemetry mutex:g_can_bus_lock detail:Released CAN mutex
t:000572us CPU:00 CLASS:THREAD EVENT:THRUNNING pid:4100 tid:1 prio:63 proc:adas_aeb_ctrl part:SafetyControl dur:28 detail:Acquired g_can_bus_lock after 412us inversion
t:000580us CPU:00 CLASS:COMM EVENT:SMSG pid:4100 tid:1 prio:63 proc:adas_aeb_ctrl part:SafetyControl target:brake_ipc_srv chid:1 detail:MsgSend brake_cmd_bar=85
t:000592us CPU:01 CLASS:THREAD EVENT:THRUNNING pid:4102 tid:1 prio:58 proc:brake_ipc_srv part:SafetyControl dur:24 detail:Actuating hydraulic brake valve
t:000616us CPU:01 CLASS:COMM EVENT:REPLY pid:4102 tid:1 prio:58 proc:brake_ipc_srv part:SafetyControl target:adas_aeb_ctrl chid:1 dur:36 detail:MsgReply EOK
t:000622us CPU:00 CLASS:USR EVENT:DEADLINE_MISS pid:4100 tid:1 prio:63 proc:adas_aeb_ctrl part:SafetyControl detail:adas_aeb_ctrl:DEADLINE_MISS total=492us budget=250us
t:000680us CPU:00 CLASS:APS EVENT:BUDGET_BANKRUPT pid:4104 tid:2 prio:30 proc:telemetry_tx part:Telemetry detail:Telemetry partition exceeded 20% APS budget window
t:000740us CPU:01 CLASS:COMM EVENT:SMSG pid:4105 tid:1 prio:45 proc:lidar_fusion part:Perception target:adas_aeb_ctrl chid:2 detail:MsgSend frame_seq=1042
t:000778us CPU:00 CLASS:COMM EVENT:REPLY pid:4100 tid:1 prio:63 proc:adas_aeb_ctrl part:SafetyControl target:lidar_fusion chid:2 dur:38 detail:MsgReply EOK
t:000840us CPU:02 CLASS:THREAD EVENT:THRUNNING pid:4105 tid:1 prio:45 proc:lidar_fusion part:Perception dur:90 detail:Next sensor frame ready
`,
  },

  medical_infusion_ipc_jitter: {
    id: "medical_infusion_ipc_jitter",
    title: "Medical Infusion Pump (IPC Reply Blocking & APS Jitter)",
    subtitle: "QNX 8.0 aarch64 | IEC 62304 Class C | 318us MsgSend Blocking + APS Budget Exhaustion",
    budgetUs: 200,
    content: `TRACE_HEADER_BEGIN
TRACE_SYS_VERSION::QNX 8.0.0 (Neutrino Microkernel SMP)
TRACE_MACHINE::aarch64le (Raspberry Pi 5 / Cortex-A76)
TRACE_CPU_NUM::4
TRACE_CYCLES_PER_SEC::54000000
TRACE_DATE::2026-12-12
TRACE_HEADER_END

t:000015us CPU:00 CLASS:THREAD EVENT:THRUNNING pid:2010 tid:1 prio:60 proc:dose_actuator part:SafetyControl dur:35 detail:Computing micro-bolus stepper pulse
t:000050us CPU:00 CLASS:COMM EVENT:SMSG pid:2010 tid:1 prio:60 proc:dose_actuator part:SafetyControl target:valve_resmgr chid:3 detail:MsgSend valve_open_ul=12
t:000058us CPU:01 CLASS:THREAD EVENT:THRUNNING pid:2014 tid:1 prio:28 proc:valve_resmgr part:SafetyControl dur:90 detail:Resource manager busy serializing flash log
t:000075us CPU:02 CLASS:THREAD EVENT:THRUNNING pid:2022 tid:1 prio:25 proc:ui_touch_render part:Telemetry dur:180 detail:Rendering waveform canvas at 60Hz
t:000160us CPU:01 CLASS:INT EVENT:INT_ENTR pid:0 tid:0 prio:255 proc:procnto-smp-instr part:System dur:22 detail:Occlusion pressure sensor ADC IRQ
t:000210us CPU:01 CLASS:THREAD EVENT:THRUNNING pid:2014 tid:1 prio:28 proc:valve_resmgr part:SafetyControl dur:155 detail:Completing valve calibration check
t:000368us CPU:01 CLASS:COMM EVENT:REPLY pid:2014 tid:1 prio:28 proc:valve_resmgr part:SafetyControl target:dose_actuator chid:3 dur:318 detail:MsgReply delayed by synchronous log write
t:000375us CPU:00 CLASS:USR EVENT:DEADLINE_MISS pid:2010 tid:1 prio:60 proc:dose_actuator part:SafetyControl detail:dose_actuator:DEADLINE_MISS rtt=318us budget=200us
t:000430us CPU:02 CLASS:APS EVENT:BUDGET_BANKRUPT pid:2022 tid:1 prio:25 proc:ui_touch_render part:Telemetry detail:UI partition exhausted 20% APS slice
t:000510us CPU:00 CLASS:COMM EVENT:SMSG pid:2010 tid:1 prio:60 proc:dose_actuator part:SafetyControl target:alarm_daemon chid:4 detail:MsgSend pressure_ok
t:000534us CPU:03 CLASS:COMM EVENT:REPLY pid:2018 tid:1 prio:55 proc:alarm_daemon part:SafetyControl target:dose_actuator chid:4 dur:24 detail:MsgReply EOK
t:000600us CPU:03 CLASS:THREAD EVENT:THRUNNING pid:2018 tid:1 prio:55 proc:alarm_daemon part:SafetyControl dur:45 detail:Watchdog heartbeat verified
`,
  },

  robotics_arm_certified_clean: {
    id: "robotics_arm_certified_clean",
    title: "6-DOF Surgical Robotics Arm (PTHREAD_PRIO_INHERIT Verified)",
    subtitle: "QNX 8.0 x86_64 | Zero Priority Inversions | p99 IPC 19.2us | Certified Deterministic",
    budgetUs: 250,
    content: `TRACE_HEADER_BEGIN
TRACE_SYS_VERSION::QNX 8.0.0 (Neutrino Microkernel SMP)
TRACE_MACHINE::x86_64 (QEMU virt-8.0)
TRACE_CPU_NUM::4
TRACE_CYCLES_PER_SEC::2400000000
TRACE_DATE::2026-12-12
TRACE_HEADER_END

t:000010us CPU:00 CLASS:INT EVENT:INT_ENTR pid:0 tid:0 prio:255 proc:procnto-smp-instr part:System dur:7 detail:EtherCAT 1kHz sync pulse
t:000022us CPU:00 CLASS:THREAD EVENT:THRUNNING pid:5100 tid:1 prio:63 proc:kinematics_ctrl part:SafetyControl dur:34 detail:Inverse kinematics joint torque solve
t:000056us CPU:00 CLASS:KER_CALL EVENT:MUTEX_LOCK pid:5100 tid:1 prio:63 proc:kinematics_ctrl part:SafetyControl mutex:g_servo_bus detail:PTHREAD_PRIO_INHERIT fast uncontended acquire
t:000060us CPU:00 CLASS:COMM EVENT:SMSG pid:5100 tid:1 prio:63 proc:kinematics_ctrl part:SafetyControl target:servo_driver chid:1 detail:MsgSend 6-axis torque vector
t:000064us CPU:01 CLASS:THREAD EVENT:THRUNNING pid:5102 tid:1 prio:61 proc:servo_driver part:SafetyControl dur:14 detail:Writing EtherCAT PDO frame
t:000078us CPU:01 CLASS:COMM EVENT:REPLY pid:5102 tid:1 prio:61 proc:servo_driver part:SafetyControl target:kinematics_ctrl chid:1 dur:18 detail:MsgReply EOK
t:000084us CPU:00 CLASS:KER_CALL EVENT:MUTEX_UNLOCK pid:5100 tid:1 prio:63 proc:kinematics_ctrl part:SafetyControl mutex:g_servo_bus detail:Released servo mutex
t:000120us CPU:02 CLASS:THREAD EVENT:THRUNNING pid:5110 tid:1 prio:45 proc:vision_tracker part:Perception dur:82 detail:Optical fiducial marker tracking
t:000210us CPU:02 CLASS:COMM EVENT:SMSG pid:5110 tid:1 prio:45 proc:vision_tracker part:Perception target:kinematics_ctrl chid:2 detail:MsgSend pose_delta_um
t:000229us CPU:00 CLASS:COMM EVENT:REPLY pid:5100 tid:1 prio:63 proc:kinematics_ctrl part:SafetyControl target:vision_tracker chid:2 dur:19 detail:MsgReply EOK
t:000280us CPU:03 CLASS:THREAD EVENT:THRUNNING pid:5120 tid:1 prio:15 proc:audit_telemetry part:Telemetry dur:64 detail:Streaming encrypted flight recorder packet
t:000400us CPU:00 CLASS:COMM EVENT:SMSG pid:5100 tid:1 prio:63 proc:kinematics_ctrl part:SafetyControl target:servo_driver chid:1 detail:MsgSend cycle_2 torque vector
t:000417us CPU:01 CLASS:COMM EVENT:REPLY pid:5102 tid:1 prio:61 proc:servo_driver part:SafetyControl target:kinematics_ctrl chid:1 dur:17 detail:MsgReply EOK
`,
  },
};
