# shellcheck shell=bash
# Funções da base de dados da memória, usadas pelo instalador e pelo comando "astro".
# O acesso é por socket local e pelo utilizador do sistema: não há palavras-passe nem porta de rede.

como_astro() { (cd / && exec setpriv --reuid=astro --regid=astro --init-groups --no-new-privs "$@"); }
como_postgres() { (cd / && exec setpriv --reuid=postgres --regid=postgres --init-groups "$@"); }

# Cria a base, se faltar. Só um administrador pode instalar a extensão vector.
memoria_base() { # memoria_base BASE
  if [[ $(como_postgres psql -qAtX -c "select 1 from pg_roles where rolname = 'astro'") != 1 ]]; then
    como_postgres createuser astro
  fi
  if [[ $(como_postgres psql -qAtX -c "select 1 from pg_database where datname = '$1'") != 1 ]]; then
    como_postgres createdb --owner=astro "$1"
  fi
  como_postgres psql -qX -v ON_ERROR_STOP=1 -d "$1" \
    -c 'set client_min_messages = warning' \
    -c 'create extension if not exists vector schema public' \
    -c 'create extension if not exists unaccent schema public'
}

# Aplica as migrações e calcula o que falte para pesquisar por significado.
memoria_atualizar() { # memoria_atualizar BASE
  local cli=(como_astro env HOME=/var/lib/astro/casa ASTRO_MODEL_DIR=/opt/astro/modelos
    "ASTRO_DATABASE_URL=postgres://astro@/$1?host=/var/run/postgresql"
    /opt/astro/node/bin/node /opt/astro/packages/openclaw-memory/dist/cli.js)
  "${cli[@]}" migrate && "${cli[@]}" index
}

memoria_guardar() { # memoria_guardar FICHEIRO
  como_astro pg_dump --format=custom --schema=memory astro >"$1"
}

# Enche uma base nova a partir de uma cópia, tal como ela estava. Não toca na que está em uso.
memoria_encher() { # memoria_encher FICHEIRO BASE
  como_postgres dropdb --if-exists "$2" 2>/dev/null
  memoria_base "$2" && como_astro pg_restore --exit-on-error --single-transaction --no-owner -d "$2" <"$1"
}

memoria_carregar() { # memoria_carregar FICHEIRO BASE
  memoria_encher "$1" "$2" && memoria_atualizar "$2"
}

memoria_factos() { como_astro psql -qAtX -d astro -c 'select count(*) from memory.facts where superseded_at is null' 2>/dev/null; }

# Põe uma base no lugar da que está em uso, que fica com outro nome. O Gateway tem de estar parado.
memoria_trocar() { # memoria_trocar NOVA ANTERIOR
  como_postgres psql -qAtX -o /dev/null -c "select pg_terminate_backend(pid) from pg_stat_activity where datname in ('astro', '$1')"
  como_postgres psql -qX -v ON_ERROR_STOP=1 -1 -c "alter database astro rename to $2" -c "alter database $1 rename to astro"
}
