# KevScope QNX 8.0 Target Makefile (QNX SDP 8.0)
# Usage after sourcing qnxsdp-env.sh:
#   make ARCH=x86_64
#   make ARCH=aarch64le

ARCH ?= x86_64
CC = qcc
CFLAGS = -Vgcc_nto$(ARCH) -O2 -Wall -Wextra -std=c11
LDFLAGS = -Vgcc_nto$(ARCH) -lpthread

TARGET = ipc_workload_$(ARCH)

all: $(TARGET)

$(TARGET): ipc_workload.c
	$(CC) $(CFLAGS) -o $@ $< $(LDFLAGS)

ifs: $(TARGET)
	mkifs -v qnx8-qemu.build qnx8-kevscope-$(ARCH).ifs

clean:
	rm -f ipc_workload_* *.ifs *.kev *.txt

.PHONY: all ifs clean
