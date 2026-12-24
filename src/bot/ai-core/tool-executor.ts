import { ToolExecutionStatus } from '@prisma/client';
import { executeAssistantTool, type AssistantToolExecution } from '../assistant-tools.js';
import prisma from '../../storage/prisma.js';
import { decryptSensitive, encryptSensitive, hashPayload } from '../../security/crypto.js';
import { createPendingAction, claimPendingAction, failPendingAction, readPendingAction } from '../../security/pending-actions.js';
import { getToolDefinition } from './tool-registry.js';
import type { ConversationTurnContext, NormalizedToolCall, ToolRole } from './types.js';
import { validateToolPolicy } from './tool-policy.js';
import { getUserCards } from '../../services/cardsService.js';
import { resolveUserReference } from '../../security/access-service.js';
import { formatProgressiveMessage } from '../presentation/presenter.js';

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, stableValue(item)]));
  }
  return value;
}

function fingerprint(turnId: string, call: NormalizedToolCall): string {
  return hashPayload(JSON.stringify({ turnId, name: call.name, args: stableValue(call.args) }));
}

export async function executeToolCall(input: {
  chatId: string;
  role: ToolRole;
  turnId: string;
  call: NormalizedToolCall;
  userText: string;
  turnContext?: ConversationTurnContext;
}): Promise<AssistantToolExecution> {
  const definition = getToolDefinition(input.call.name);
  if (!definition) return { result: { success: false, error: 'UNKNOWN_TOOL' } };
  if (!definition.roles.includes(input.role)) return { result: { success: false, error: 'TOOL_FORBIDDEN' } };
  const policy = await validateToolPolicy(input.chatId, input.userText, input.call, input.turnContext);
  if (!policy.allowed) return { result: policy.result };

  const key = fingerprint(input.turnId, input.call);
  const existing = await prisma.toolExecution.findUnique({ where: { fingerprint: key } });
  if (existing?.status === ToolExecutionStatus.SUCCEEDED && existing.resultEncrypted) {
    return JSON.parse(decryptSensitive(existing.resultEncrypted)) as AssistantToolExecution;
  }
  if (existing?.status === ToolExecutionStatus.RUNNING) {
    return { result: { success: false, error: 'TOOL_EXECUTION_IN_PROGRESS' } };
  }
  if (existing?.status === ToolExecutionStatus.FAILED) {
    return { result: { success: false, error: existing.errorMessage || 'TOOL_EXECUTION_FAILED' } };
  }

  if (definition.destructive) {
    let preparedArgs = input.call.args;
    if (input.call.name === 'revocarUsuario' || input.call.name === 'eliminarDatosUsuario') {
      const resolved = await resolveUserReference(String(input.call.args.usuario ?? ''));
      if (resolved.status !== 'ok') return { result: { success: false, error: resolved.status.toUpperCase(), ...resolved } };
      preparedArgs = { usuario: resolved.user.telegramChatId };
    } else if (input.call.name === 'borrarTarjetaNatural') {
      const reference = String(input.call.args.tarjeta ?? '').trim().toLowerCase();
      const digits = reference.replace(/\D/g, '');
      const matches = (await getUserCards(input.chatId)).filter(card =>
        card.numeroTarjeta === digits ||
        (digits.length >= 4 && card.numeroTarjeta.endsWith(digits)) ||
        card.alias?.toLowerCase() === reference
      );
      if (matches.length !== 1) return { result: { success: false, error: matches.length > 1 ? 'AMBIGUOUS_CARD' : 'CARD_NOT_FOUND' } };
      preparedArgs = { tarjeta: matches[0].numeroTarjeta };
    }
    try {
      await prisma.toolExecution.create({
        data: {
          turnId: input.turnId,
          telegramChatId: input.chatId,
          fingerprint: key,
          toolName: input.call.name
        }
      });
    } catch {
      const raced = await prisma.toolExecution.findUnique({ where: { fingerprint: key } });
      if (raced?.status === ToolExecutionStatus.SUCCEEDED && raced.resultEncrypted) {
        return JSON.parse(decryptSensitive(raced.resultEncrypted)) as AssistantToolExecution;
      }
      return { result: { success: false, error: 'TOOL_EXECUTION_IN_PROGRESS' } };
    }

    try {
      const action = await createPendingAction({
        telegramChatId: input.chatId,
        requestedByChatId: input.chatId,
        actionType: input.call.name,
        payload: { toolName: input.call.name, args: preparedArgs }
      });
      const execution: AssistantToolExecution = {
        result: { success: false, confirmationRequired: true, pendingActionId: action.id },
        richResponse: [formatProgressiveMessage({
          icon: '⚠️',
          title: definition.confirmationText ?? 'Confirmar acción',
          facts: ['La acción todavía no se ejecutó.'],
          note: 'Esta confirmación vence en 10 minutos.',
          buttons: [[
            { text: 'Confirmar', callback_data: `AI_CONFIRM:${action.id}` },
            { text: 'Cancelar', callback_data: `AI_CANCEL:${action.id}` }
          ]]
        })]
      };
      await prisma.toolExecution.update({
        where: { fingerprint: key },
        data: {
          status: ToolExecutionStatus.SUCCEEDED,
          resultEncrypted: encryptSensitive(JSON.stringify(execution))
        }
      });
      return execution;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await prisma.toolExecution.update({
        where: { fingerprint: key },
        data: { status: ToolExecutionStatus.FAILED, errorMessage: message.slice(0, 500) }
      }).catch(() => undefined);
      return { result: { success: false, error: message } };
    }
  }

  try {
    await prisma.toolExecution.create({
      data: {
        turnId: input.turnId,
        telegramChatId: input.chatId,
        fingerprint: key,
        toolName: input.call.name
      }
    });
  } catch {
    const raced = await prisma.toolExecution.findUnique({ where: { fingerprint: key } });
    if (raced?.status === ToolExecutionStatus.SUCCEEDED && raced.resultEncrypted) {
      return JSON.parse(decryptSensitive(raced.resultEncrypted)) as AssistantToolExecution;
    }
    return { result: { success: false, error: 'TOOL_EXECUTION_IN_PROGRESS' } };
  }

  try {
    const execution = await executeAssistantTool(input.chatId, input.call.name, input.call.args);
    await prisma.toolExecution.update({
      where: { fingerprint: key },
      data: {
        status: ToolExecutionStatus.SUCCEEDED,
        resultEncrypted: encryptSensitive(JSON.stringify(execution))
      }
    });
    return execution;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await prisma.toolExecution.update({
      where: { fingerprint: key },
      data: { status: ToolExecutionStatus.FAILED, errorMessage: message.slice(0, 500) }
    });
    return { result: { success: false, error: message } };
  }
}

export async function executeConfirmedAction(actionId: string, actorChatId: string) {
  const pending = await readPendingAction(actionId);
  if (!pending) throw new Error('PENDING_ACTION_NOT_FOUND');
  if (pending.requestedByChatId !== actorChatId && pending.telegramChatId !== actorChatId) {
    throw new Error('PENDING_ACTION_FORBIDDEN');
  }
  const action = await claimPendingAction(actionId, actorChatId);
  if (!action) throw new Error('PENDING_ACTION_NOT_FOUND');
  const toolName = String(action.payload.toolName ?? '');
  const args = (action.payload.args ?? {}) as Record<string, unknown>;
  try {
    const execution = await executeAssistantTool(action.requestedByChatId, toolName, args);
    if (execution.result?.success !== true) throw new Error(execution.result?.error || 'CONFIRMED_ACTION_FAILED');
    return execution;
  } catch (error) {
    await failPendingAction(actionId, error);
    throw error;
  }
}
