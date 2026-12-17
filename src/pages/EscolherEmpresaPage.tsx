// src/pages/EscolherEmpresaPage.tsx
//
// Login único para várias empresas (dez/2026): quando o mesmo e-mail e a mesma senha dão acesso
// a mais de uma empresa-cliente, o ProtectedRoute leva a pessoa para cá logo depois do login.
// Ela escolhe a empresa e o portal passa a mostrar só os dados dessa empresa; "Trocar de
// empresa" (no topo do portal) volta para esta tela. A escolha vale só para esta aba.

import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/Button'
import { USUARIO_CLIENTE_PERFIL_LABEL } from '@/types/usuarioCliente'

export function EscolherEmpresaPage() {
  const { user, selecionarEmpresa, logout } = useAuth()
  const navigate = useNavigate()
  const [escolhendo, setEscolhendo] = useState<string | null>(null)
  const [erro, setErro] = useState<string | undefined>()

  if (!user || user.role !== 'cliente') return <Navigate to="/login" replace />

  const empresas = user.empresas ?? []
  // Só uma empresa (ou nenhuma lista): não há o que escolher.
  if (empresas.length < 2) return <Navigate to="/cliente" replace />

  async function escolher(usuarioClienteId: string) {
    setErro(undefined)
    setEscolhendo(usuarioClienteId)
    const resultado = await selecionarEmpresa(usuarioClienteId)
    if (!resultado.success) {
      setEscolhendo(null)
      setErro(resultado.error)
      return
    }
    navigate('/cliente', { replace: true })
  }

  function sair() {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <main className="flex min-h-screen flex-col items-center bg-paper px-6 py-12">
      <Logo size="lg" />
      <div className="mt-10 w-full max-w-md">
        <h1 className="font-['Lora',serif] text-3xl font-semibold tracking-tight text-forest-deep">
          Escolha a empresa
        </h1>
        <p className="mb-6 mt-2 font-body text-base text-ink-soft">
          Olá, {user.name}. Seu acesso atende mais de uma empresa. Com qual delas você quer trabalhar agora?
          Você pode trocar de empresa a qualquer momento, pelo topo da tela.
        </p>

        {erro && (
          <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 font-body text-sm text-red-700">
            {erro}
          </p>
        )}

        <ul className="flex flex-col gap-3">
          {empresas.map((empresa) => (
            <li key={empresa.usuarioClienteId}>
              <button
                type="button"
                disabled={escolhendo !== null}
                onClick={() => escolher(empresa.usuarioClienteId)}
                className="flex w-full items-center justify-between rounded-xl border border-ink-soft/20 bg-white px-4 py-3.5 text-left transition-colors hover:border-forest hover:bg-forest-mist focus-visible:outline focus-visible:outline-2 focus-visible:outline-forest disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="min-w-0">
                  <span className="block truncate font-body text-base font-semibold text-ink">{empresa.nome}</span>
                  <span className="block font-mono text-[11px] uppercase tracking-wide text-brass">
                    {USUARIO_CLIENTE_PERFIL_LABEL[empresa.perfil]}
                  </span>
                </span>
                <span className="ml-3 shrink-0 font-body text-sm font-semibold text-forest-deep">
                  {escolhendo === empresa.usuarioClienteId ? 'Entrando…' : 'Entrar'}
                </span>
              </button>
            </li>
          ))}
        </ul>

        <div className="mt-6 flex justify-center">
          <Button type="button" variant="ghost" onClick={sair} disabled={escolhendo !== null}>
            Sair
          </Button>
        </div>
      </div>
    </main>
  )
}
