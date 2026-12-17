import { Processor, WorkerHost } from '@nestjs/bullmq'
import { Job } from 'bullmq'
import { Logger } from '@nestjs/common'
import { AutomationEngineService } from '../modules/automation/automation-engine.service'

@Processor('automation-actions', { drainDelay: 30, stalledInterval: 120_000 })
export class AutomationProcessor extends WorkerHost {
  private readonly logger = new Logger(AutomationProcessor.name)

  constructor(private engine: AutomationEngineService) {
    super()
  }

  async process(job: Job) {
    if (job.data.runId) return this.engine.processRun(job.data.runId, job.data.actionIndex)
    // Jobs queued before durable runs were introduced must still validate the rule.
    // They cannot guarantee ordering, so cancel them rather than running stale actions.
    this.logger.warn(`Discarded legacy automation job ${job.id}; trigger the rule again to create a tracked execution`)
    return
  }
}
