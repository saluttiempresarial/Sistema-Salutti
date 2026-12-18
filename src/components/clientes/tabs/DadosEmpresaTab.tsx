import type { ClienteDadosEmpresa, ClienteStatus, PorteEmpresa, PortalClienteId, StatusPortalCliente } from '@/types/cliente'
import {
  SEGMENTOS_DISPONIVEIS,
  PORTE_EMPRESA_LABEL,
  PORTAIS_CLIENTE,
  STATUS_PORTAL_CLIENTE_LABEL,
  normalizarPortais,
} from '@/types/cliente'
import { TextField } from '@/components/TextField'
import { SelectField } from '@/components/SelectField'
import { maskCNPJ } from '@/utils/masks'
import type { ClienteFormErrors } from '@/hooks/useClienteForm'

interface DadosEmpresaTabProps {
  empresa: ClienteDadosEmpresa
  status: ClienteStatus
  errors: ClienteFormErrors
  onChange: (patch: Partial<ClienteDadosEmpresa>) => void
  onChangeStatus: (status: ClienteStatus) => void
  onClearError: (campo: keyof ClienteFormErrors) => void
}

const STATUS_OPTIONS = [
  { value: 'ativo', label: 'Ativo' },
  { value: 'inativo', label: 'Inativo' },
]

const STATUS_PORTAL_OPTIONS = Object.entries(STATUS_PORTAL_CLIENTE_LABEL).map(([value, label]) => ({ value, label }))

const PORTE_OPTIONS = Object.entries(PORTE_EMPRESA_LABEL).map(([value, label]) => ({ value, label }))

export function DadosEmpresaTab({
  empresa,
  status,
  errors,
  onChange,
  onChangeStatus,
  onClearError,
}: DadosEmpresaTabProps) {
  const portais = normalizarPortais(empresa.portais)

  // Marca o portal como Ativo/Inativo; vazio = "Não informado" (remove a marcação).
  function alterarPortal(id: PortalClienteId, valor: string) {
    const status = { ...portais.status }
    if (valor === 'ativo' || valor === 'inativo') status[id] = valor as StatusPortalCliente
    else delete status[id]
    onChange({ portais: { ...portais, status } })
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField
        label="Razão Social *"
        value={empresa.razaoSocial}
        error={errors.razaoSocial}
        onChange={(e) => {
          onChange({ razaoSocial: e.target.value })
          onClearError('razaoSocial')
        }}
        className="sm:col-span-2"
      />
      <TextField
        label="Grupo Econômico *"
        value={empresa.nomeFantasia}
        error={errors.nomeFantasia}
        onChange={(e) => {
          onChange({ nomeFantasia: e.target.value })
          onClearError('nomeFantasia')
        }}
      />
      <TextField
        label="CNPJ *"
        value={empresa.cnpj}
        error={errors.cnpj}
        placeholder="00.000.000/0000-00"
        onChange={(e) => {
          onChange({ cnpj: maskCNPJ(e.target.value) })
          onClearError('cnpj')
        }}
      />
      <SelectField
        label="Segmento *"
        value={empresa.segmento}
        error={errors.segmento}
        placeholder="Selecione um segmento"
        options={SEGMENTOS_DISPONIVEIS.map((s) => ({ value: s, label: s }))}
        onChange={(e) => {
          onChange({ segmento: e.target.value })
          onClearError('segmento')
        }}
      />
      <SelectField
        label="Porte da empresa *"
        value={empresa.porte}
        placeholder="Selecione"
        options={PORTE_OPTIONS}
        onChange={(e) => onChange({ porte: e.target.value as PorteEmpresa })}
      />
      <TextField
        label="Inscrição Estadual"
        value={empresa.inscricaoEstadual}
        onChange={(e) => onChange({ inscricaoEstadual: e.target.value })}
      />
      <TextField
        label="Site"
        type="url"
        placeholder="https://"
        value={empresa.site}
        onChange={(e) => onChange({ site: e.target.value })}
        className="sm:col-span-2"
      />
      <SelectField
        label="Status do cliente *"
        value={status}
        options={STATUS_OPTIONS}
        onChange={(e) => onChangeStatus(e.target.value as ClienteStatus)}
      />

      {/* Portais de compras em que o cliente tem cadastro (18/12/2026). */}
      <div className="sm:col-span-2">
        <p className="font-body text-sm font-semibold text-forest-deep">Portais</p>
        <p className="mt-0.5 font-body text-xs text-ink-soft">
          Informe se o cadastro do cliente em cada portal está ativo ou inativo. Deixe em &quot;Não informado&quot; o
          que ainda não foi conferido.
        </p>
      </div>
      {PORTAIS_CLIENTE.map(({ id, rotulo }) => (
        <SelectField
          key={id}
          label={rotulo}
          value={portais.status[id] ?? ''}
          placeholder="Não informado"
          options={STATUS_PORTAL_OPTIONS}
          onChange={(e) => alterarPortal(id, e.target.value)}
        />
      ))}
      {/* Campo sempre aberto: o nome do "Outro / portal próprio" pode ser digitado a qualquer momento. */}
      <TextField
        label="Nome do outro portal / portal próprio"
        value={portais.outroNome}
        placeholder="Digite o nome do portal"
        onChange={(e) => onChange({ portais: { ...portais, outroNome: e.target.value } })}
      />
    </div>
  )
}
