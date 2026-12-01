#!/bin/sh
# reset-password: a new password for a Reelhouse account, from the server's own console (a forgotten admin password).
#   docker exec -it reelhouse reset-password     (Portainer: the container's Console, then reset-password)
# See server/cli/reset-password.js.
exec node --disable-warning=ExperimentalWarning /app/server/cli/reset-password.js "$@"
