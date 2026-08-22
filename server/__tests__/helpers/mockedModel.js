const createMockModel = (name) => {
  const chainable = {
    _query: null,
    _modelName: name,

    populate() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    select() { return this; },
    session() { return this; },

    exec: jest.fn().mockReturnThis(),
    then: undefined,
    catch: undefined,
  };

  const model = jest.fn().mockReturnValue(chainable);

  model.find = jest.fn().mockReturnValue(chainable);
  model.findById = jest.fn().mockReturnThis();
  model.findOne = jest.fn().mockResolvedValue(null);
  model.create = jest.fn().mockResolvedValue({ _id: 'new-id' });
  model.findByIdAndUpdate = jest.fn().mockResolvedValue({});
  model.findByIdAndDelete = jest.fn().mockResolvedValue({});
  model.countDocuments = jest.fn().mockResolvedValue(0);

  return model;
};

const mockSession = {
  startTransaction: jest.fn(),
  commitTransaction: jest.fn(),
  abortTransaction: jest.fn(),
  endSession: jest.fn(),
};

module.exports = { createMockModel, mockSession };
