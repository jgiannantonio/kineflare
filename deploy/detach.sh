# shellcheck shell=bash
# Sourced by start.sh and tunnel.sh. `detach cmd args... &` runs the command in a new session:
# no terminal, so it outlives the one that started it, and its own process group, whose id is
# the `$!` the caller saves, so stop scripts can end it with everything it started.
#
# Linux has the `setsid` command. macOS does not, so there perl (which macOS ships) makes the
# same system call. Either way the command is exec'd, keeping the pid the caller saw.
detach() {
  if command -v setsid > /dev/null 2>&1; then
    exec setsid "$@"
  fi
  exec perl -MPOSIX -e 'POSIX::setsid() or die "setsid: $!\n"; exec { $ARGV[0] } @ARGV or die "exec $ARGV[0]: $!\n"' "$@"
}
